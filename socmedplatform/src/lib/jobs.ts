import "server-only";
import { db } from "./db";
import { getConfig } from "./config";
import { notifyProfile, notifyUser } from "./notify";
import { buildWhere, TYPE_BY_PATH } from "./discovery";

/**
 * Background jobs. Run via POST /api/jobs (e.g. Vercel Cron or any scheduler) every 15–60 minutes.
 * Each job is idempotent and safe to re-run.
 */
export async function runJobs(now = new Date()) {
  const out: Record<string, number> = {};
  const reviewsCfg = await getConfig("reviews");

  // 1) Double-blind reviews: reveal after the window even if only one side reviewed.
  const cutoff = new Date(now.getTime() - reviewsCfg.revealAfterDays * 86400_000);
  out.reviewsRevealed = (await db.review.updateMany({ where: { state: "PENDING_REVEAL", createdAt: { lte: cutoff } }, data: { state: "PUBLISHED" } })).count;

  // 2) Booking reminders ~24h ahead.
  const soon = await db.booking.findMany({ where: { status: "CONFIRMED", reminderSentAt: null, startsAt: { gte: now, lte: new Date(now.getTime() + 26 * 3600_000) } } });
  for (const b of soon) {
    for (const pid of [b.providerProfileId, b.requesterProfileId]) await notifyProfile(pid, "bookings", { title: "Reminder: booking tomorrow", link: "/app/bookings" });
    await db.booking.update({ where: { id: b.id }, data: { reminderSentAt: now } });
  }
  out.bookingReminders = soon.length;

  // 3) Unanswered proposals older than 3 days → gentle nudge to the recipient (once).
  const stale = await db.deal.findMany({ where: { status: "PROPOSED", createdAt: { lte: new Date(now.getTime() - 3 * 86400_000) }, events: { none: { type: "nudge" } } }, take: 200 });
  for (const d of stale) {
    await notifyProfile(d.recipientProfileId, "deals", { title: "A proposal is waiting for your reply", body: d.title, link: `/app/deals/${d.id}` });
    await db.dealEvent.create({ data: { dealId: d.id, type: "nudge" } });
  }
  out.proposalNudges = stale.length;

  // 4) Advertiser permit / verification document expiry reminders (30 days out).
  const expiring = await db.influencerDetails.findMany({ where: { permitExpiresAt: { gte: now, lte: new Date(now.getTime() + 30 * 86400_000) } }, select: { profileId: true } });
  for (const e of expiring) {
    const already = await db.notification.findFirst({ where: { type: "account", title: "Your advertiser permit expires soon", createdAt: { gte: new Date(now.getTime() - 14 * 86400_000) }, user: { profiles: { some: { id: e.profileId } } } } });
    if (!already) await notifyProfile(e.profileId, "account", { title: "Your advertiser permit expires soon", link: `/app/profiles/${e.profileId}/edit` });
  }
  out.permitReminders = expiring.length;
  out.docsExpired = (await db.verificationDocument.updateMany({ where: { status: "APPROVED", expiresAt: { lt: now } }, data: { status: "EXPIRED" } })).count;

  // 5) Payout auto-eligibility safety net: completed deals with no open dispute.
  const payoutCfg = await getConfig("payouts");
  const held = await db.payout.findMany({ where: { status: "HELD", deal: { status: "COMPLETED", completedAt: { lte: new Date(now.getTime() - payoutCfg.autoEligibleAfterDays * 86400_000) }, disputes: { none: { status: { in: ["OPEN", "UNDER_REVIEW"] } } } } } });
  for (const p of held) await db.payout.update({ where: { id: p.id }, data: { status: "ELIGIBLE", holdReason: null } });
  out.payoutsEligible = held.length;

  // 6) Saved-search alerts (at most daily per search).
  const searches = await db.savedSearch.findMany({ where: { alert: true, OR: [{ lastAlertAt: null }, { lastAlertAt: { lte: new Date(now.getTime() - 86400_000) } }] }, take: 500 });
  let alerts = 0;
  for (const s of searches) {
    const since = s.lastAlertAt ?? s.createdAt;
    const sp = Object.fromEntries(new URLSearchParams(s.query));
    let count = 0;
    if (s.scope === "campaigns") count = await db.campaign.count({ where: { status: "OPEN", visibility: "PUBLIC", createdAt: { gt: since } } });
    else if (TYPE_BY_PATH[s.scope]) count = await db.profile.count({ where: { AND: [buildWhere(TYPE_BY_PATH[s.scope], sp), { createdAt: { gt: since } }] } });
    if (count > 0) {
      await notifyUser(s.userId, "opportunities", { title: `${count} new result${count > 1 ? "s" : ""} for “${s.name}”`, link: s.scope === "campaigns" ? `/campaigns?${s.query}` : `/discover/${s.scope}?${s.query}` });
      alerts++;
    }
    await db.savedSearch.update({ where: { id: s.id }, data: { lastAlertAt: now } });
  }
  out.searchAlerts = alerts;

  // 7) Churn signals → helpful nudges (never fake urgency). Profiles drafted >7 days ago and never published.
  const drafts = await db.profile.findMany({ where: { status: "DRAFT", createdAt: { lte: new Date(now.getTime() - 7 * 86400_000) }, updatedAt: { lte: new Date(now.getTime() - 7 * 86400_000) } }, take: 200 });
  for (const p of drafts) {
    const sent = await db.notification.findFirst({ where: { userId: p.ownerUserId, title: { startsWith: "Finish your profile" } } });
    if (!sent) await notifyUser(p.ownerUserId, "account", { title: `Finish your profile: ${p.displayName}`, body: "Published, complete profiles are the ones that get matched. It takes about 5 minutes.", link: `/app/profiles/${p.id}/edit` });
  }
  out.draftNudges = drafts.length;

  // 8) Retention interventions — helpful, never urgent-sounding, each sent at most once.
  const once = async (userId: string, title: string, link: string) => !(await db.notification.findFirst({ where: { userId, title, link } }));
  //  a) Open campaigns with no proposals after a week → offer assisted matchmaking.
  const quiet = await db.campaign.findMany({ where: { status: "OPEN", createdAt: { lte: new Date(now.getTime() - 7 * 86400_000) }, deals: { none: {} } }, include: { brand: { select: { ownerUserId: true } } }, take: 200 });
  for (const c of quiet) if (await once(c.brand.ownerUserId, `No proposals yet for “${c.name}”`, `/app/campaigns/${c.id}`)) await notifyUser(c.brand.ownerUserId, "opportunities", { title: `No proposals yet for “${c.name}”`, body: "Review the recommended creators on the campaign page, or ask us for assisted matchmaking.", link: `/app/campaigns/${c.id}` });
  out.quietCampaigns = quiet.length;
  //  b) Recurring-campaign partners completed 60+ days ago → suggest rebooking.
  const rebook = await db.deal.findMany({ where: { status: "COMPLETED", completedAt: { lte: new Date(now.getTime() - 60 * 86400_000), gte: new Date(now.getTime() - 120 * 86400_000) }, campaign: { recurring: true } }, include: { initiator: { select: { ownerUserId: true } }, recipient: { select: { displayName: true, id: true } } }, take: 200 });
  for (const d of rebook) if (await once(d.initiator.ownerUserId, `Rebook ${d.recipient.displayName}?`, `/app/deals/new?to=${d.recipient.id}`)) await notifyUser(d.initiator.ownerUserId, "opportunities", { title: `Rebook ${d.recipient.displayName}?`, body: "Your recurring campaign with them finished two months ago.", link: `/app/deals/new?to=${d.recipient.id}` });
  out.rebookSuggestions = rebook.length;
  //  c) Published creators with no activity for 30 days and no deals → point to the likely gaps (once).
  const idle = await db.profile.findMany({ where: { status: "PUBLISHED", type: { in: ["PODCAST", "INFLUENCER", "GUEST"] }, isDemo: false, createdAt: { lte: new Date(now.getTime() - 30 * 86400_000) }, dealsReceived: { none: {} }, dealsInitiated: { none: {} } }, take: 200 });
  for (const p of idle) if (await once(p.ownerUserId, `Get more enquiries for ${p.displayName}`, `/app/profiles/${p.id}/edit`)) await notifyUser(p.ownerUserId, "account", { title: `Get more enquiries for ${p.displayName}`, body: p.completeness < 80 ? "Profiles with audience data, packages and a verified channel get found more. Here's what's missing." : "Try applying to open campaigns that fit you.", link: p.completeness < 80 ? `/app/profiles/${p.id}/edit` : "/app/opportunities" });
  out.idleProfiles = idle.length;
  //  d) Monthly performance summary on the 1st (UAE time), once per month.
  const uaeDay = new Date(now.getTime() + 4 * 3600_000).getUTCDate();
  if (uaeDay === 1) {
    const since = new Date(now.getTime() - 31 * 86400_000);
    const actives = await db.profile.findMany({ where: { status: "PUBLISHED", isDemo: false }, select: { id: true, displayName: true, ownerUserId: true }, take: 2000 });
    const ym = now.toISOString().slice(0, 7);
    let sent = 0;
    for (const p of actives) {
      if (!(await once(p.ownerUserId, `Your ${ym} summary: ${p.displayName}`, "/app/analytics"))) continue;
      const [views, deals, done] = await Promise.all([
        db.analyticsEvent.count({ where: { name: "profile_view", createdAt: { gte: since }, props: { path: ["profileId"], equals: p.id } } }),
        db.deal.count({ where: { OR: [{ initiatorProfileId: p.id }, { recipientProfileId: p.id }], createdAt: { gte: since } } }),
        db.deal.count({ where: { OR: [{ initiatorProfileId: p.id }, { recipientProfileId: p.id }], status: "COMPLETED", completedAt: { gte: since } } }),
      ]);
      if (views + deals + done === 0) continue;
      await notifyUser(p.ownerUserId, "opportunities", { title: `Your ${ym} summary: ${p.displayName}`, body: `${views} profile views · ${deals} new deals · ${done} completed. Details on your Performance page.`, link: "/app/analytics" });
      sent++;
    }
    out.monthlySummaries = sent;
  }
  return out;
}
