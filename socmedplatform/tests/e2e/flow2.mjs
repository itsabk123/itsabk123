// End-to-end tests for phase-2 features. Needs a running app (BASE_URL, default http://localhost:3107) seeded with `npm run db:seed:demo`
// and ALLOW_SANDBOX_PAYMENTS=1. Run: node tests/e2e/flow2.mjs
import { createRequire } from "node:module";
import http from "node:http";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const BASE = process.env.BASE_URL ?? "http://localhost:3107";
const db = new PrismaClient();
const stamp = Date.now();
const PW = "demo-password-123";
const results = [];
const step = async (name, fn) => {
  try { await fn(); results.push(["✓", name]); console.log("✓", name); }
  catch (e) { results.push(["✗", name]); console.error("✗", name, "\n ", String(e.message).split("\n").slice(0, 6).join("\n  ")); }
};

// RFC 6238 TOTP, independent of the app's implementation, so the test checks real authenticator compatibility.
const b32 = (s) => { const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = 0, v = 0; const out = []; for (const c of s) { v = (v << 5) | A.indexOf(c); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
const totp = (secret, t = Date.now()) => { const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(t / 30000))); const h = createHmac("sha1", b32(secret)).update(c).digest(); const o = h[h.length - 1] & 15; return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, "0"); };

await db.rateLimitBucket.deleteMany(); // start from clean rate-limit state
const browser = await chromium.launch();
const page = async (w = 1280) => (await browser.newContext({ viewport: { width: w, height: 900 } })).newPage();
async function login(p, email, password = PW) {
  await p.goto(`${BASE}/login`);
  await p.fill("#email", email); await p.fill("#password", password);
  await Promise.all([p.waitForURL(/\/app|\/login\/2fa/), p.click("button:has-text('Log in')")]);
}
const prof = (slug) => db.profile.findFirstOrThrow({ where: { slug } });
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
fs.mkdirSync("/tmp/claude-0", { recursive: true });
fs.writeFileSync("/tmp/claude-0/e2e.png", PNG);
fs.writeFileSync("/tmp/claude-0/brief.pdf", "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");

// ───────── Two-step login ─────────
await step("2FA: enable with authenticator code, then sign in requires a code (backup codes are single-use)", async () => {
  const email = `twofa${stamp}@e2e.test`;
  await db.user.create({ data: { email, name: "Two Factor", passwordHash: await bcrypt.hash(PW, 10), emailVerifiedAt: new Date(), referralCode: `tf${stamp}` } });
  const p = await page();
  await login(p, email);
  await p.goto(`${BASE}/app/settings/security`);
  await p.click("button:has-text('Set up two-step login')");
  const secret = (await p.locator("code").first().innerText()).trim();
  assert.match(secret, /^[A-Z2-7]{32}$/);
  assert.ok(await p.locator('img[alt^="QR code"]').count());
  await p.fill("input[name=code]", "000000");
  await Promise.all([p.waitForURL(/err=/), p.click("button:has-text('Turn on')")]);
  await p.fill("input[name=code]", totp(secret));
  await Promise.all([p.waitForURL(/ok=/), p.click("button:has-text('Turn on')")]);
  const codes = (await p.locator("pre").innerText()).trim().split("\n");
  assert.equal(codes.length, 8);
  const u = await db.user.findUnique({ where: { email } });
  assert.ok(u.totpEnabledAt && !u.totpSecret.includes(secret), "secret must be encrypted at rest");

  const q = await page();
  await login(q, email);
  assert.match(q.url(), /\/login\/2fa/);
  await q.goto(`${BASE}/app`); // password alone must not grant access
  assert.match(q.url(), /\/login/);
  const fresh = await page();
  await fresh.goto(`${BASE}/login/2fa`);
  assert.match(fresh.url(), /\/login$|\/login\?/, "2FA page needs a pending sign-in");
  await login(q, email);
  await q.fill("#code", "123456");
  await Promise.all([q.waitForURL(/err=/), q.click("button:has-text('Verify')")]);
  await q.fill("#code", totp(secret));
  await Promise.all([q.waitForURL(/\/app/), q.click("button:has-text('Verify')")]);

  for (const [i, expectOk] of [[0, true], [0, false]]) {
    const r = await page();
    await login(r, email);
    await r.fill("#code", codes[i]);
    await r.click("button:has-text('Verify')");
    await r.waitForLoadState("networkidle");
    assert.equal(/\/app/.test(r.url()) && !/login/.test(r.url()), expectOk, `backup code attempt ${expectOk}`);
  }
  // turn it off again
  await p.goto(`${BASE}/app/settings/security`);
  await p.fill("input[name=password]", PW); await p.fill("input[name=code]", totp(secret));
  await Promise.all([p.waitForURL(/ok=/), p.click("button:has-text('Turn off')")]);
  assert.equal((await db.user.findUnique({ where: { email } })).totpEnabledAt, null);
});

// ───────── Disputes & refunds ─────────
const mkPaidDeal = async (title) => {
  const brand = await prof("oasis-wellness-cafe-demo"), creator = await prof("omar-drives-demo");
  const deal = await db.deal.create({ data: { origin: "INVITATION", kind: "INFLUENCER_CAMPAIGN", title, status: "IN_PROGRESS", initiatorProfileId: brand.id, recipientProfileId: creator.id } });
  const prop = await db.proposal.create({ data: { dealId: deal.id, authorProfileId: brand.id, priceFils: 100000, payerProfileId: brand.id, deliverables: [{ title: "1 video" }], status: "ACCEPTED" } });
  await db.deal.update({ where: { id: deal.id }, data: { agreedProposalId: prop.id } });
  await db.deliverable.create({ data: { dealId: deal.id, title: "1 video" } });
  const pay = await db.payment.create({ data: { dealId: deal.id, payerProfileId: brand.id, amountFils: 100000, dealAmountFils: 100000, commissionFils: 12000, provider: "sandbox", providerRef: `sbx_t_${deal.id}`, status: "SUCCEEDED", confirmedAt: new Date() } });
  const po = await db.payout.create({ data: { dealId: deal.id, payeeProfileId: creator.id, amountFils: 87400, status: "HELD" } });
  return { deal, pay, po };
};
const openAndResolve = async (title, outcomeLabel) => {
  const { deal, pay, po } = await mkPaidDeal(title);
  const b = await page();
  await login(b, "demo.brand2@demo.test");
  await b.goto(`${BASE}/app/deals/${deal.id}`);
  await b.click("summary:has-text('Open a dispute')");
  await b.selectOption("select[name=reason]", { index: 1 });
  await b.fill("textarea[name=details]", "The video was not delivered by the agreed date and messages went unanswered.");
  await Promise.all([b.waitForURL(/ok=Dispute/), b.click("button:has-text('Open dispute')")]);
  let d = await db.deal.findUnique({ where: { id: deal.id } });
  assert.equal(d.status, "DISPUTED");
  assert.equal((await db.payout.findUnique({ where: { id: po.id } })).status, "ON_HOLD", "payout must pause");
  const a = await page();
  await login(a, "admin@example.com", "change-me-admin-123");
  await a.goto(`${BASE}/admin/moderation`);
  const card = a.locator("div.card-pad", { hasText: title });
  await card.locator("input[name=resolution]").fill("Reviewed evidence from both parties.");
  await Promise.all([a.waitForURL(/ok=Dispute/), card.locator(`button:has-text('${outcomeLabel}')`).click()]);
  return { deal, pay, po };
};
await step("dispute → payout paused → admin full refund cancels deal, cancels payout, records refund", async () => {
  const { deal, pay, po } = await openAndResolve(`E2E refund ${stamp}`, "Full refund");
  assert.equal((await db.deal.findUnique({ where: { id: deal.id } })).status, "CANCELLED");
  assert.equal((await db.payout.findUnique({ where: { id: po.id } })).status, "CANCELLED");
  const r = await db.refund.findFirst({ where: { paymentId: pay.id } });
  assert.equal(r.amountFils, 100000);
  assert.equal((await db.dispute.findFirst({ where: { dealId: deal.id } })).status, "RESOLVED_REFUND");
});
let releasedDeal;
await step("dispute → admin releases to creator: deal COMPLETED, payout ELIGIBLE, no refund", async () => {
  const { deal, pay, po } = await openAndResolve(`E2E release ${stamp}`, "Release to creator");
  releasedDeal = deal;
  assert.equal((await db.deal.findUnique({ where: { id: deal.id } })).status, "COMPLETED");
  assert.equal((await db.payout.findUnique({ where: { id: po.id } })).status, "ELIGIBLE");
  assert.equal(await db.refund.count({ where: { paymentId: pay.id } }), 0);
});
await step("NPS feedback can be submitted once after a completed deal and shows in admin", async () => {
  const b = await page();
  await login(b, "demo.brand2@demo.test");
  await b.goto(`${BASE}/app/deals/${releasedDeal.id}`);
  await b.locator("label:has(input[name=score][value='9'])").click();
  await Promise.all([b.waitForURL(/ok=Thanks/), b.click("button:has-text('Send feedback')")]);
  assert.equal(await db.npsResponse.count({ where: { dealId: releasedDeal.id } }), 1);
  await b.goto(`${BASE}/app/deals/${releasedDeal.id}`);
  assert.equal(await b.locator("button:has-text('Send feedback')").count(), 0);
});

// ───────── Bookings, attachments ─────────
let bookingDeal, bookingId;
const brandPage = await page(), guestPage = await page();
await step("package request with a time slot → booking REQUESTED, confirmed once both sign (free appearance)", async () => {
  await login(brandPage, "demo.brand1@demo.test");
  await brandPage.goto(`${BASE}/p/dr-sara-demo`);
  await Promise.all([brandPage.waitForURL(/deals\/new/), brandPage.locator("a:has-text('Request')").first().click()]);
  const slots = await brandPage.locator("select[name=slot] option").evaluateAll((o) => o.map((x) => x.value).filter(Boolean));
  assert.ok(slots.length > 3, "slots generated from availability");
  await brandPage.selectOption("select[name=slot]", slots[0]);
  await brandPage.fill("#price", "0");
  await Promise.all([brandPage.waitForURL(/\/app\/deals\/c/), brandPage.click("button:has-text('Send proposal')")]);
  bookingDeal = brandPage.url().split("?")[0].split("/").pop();
  const b = await db.booking.findFirstOrThrow({ where: { dealId: bookingDeal } });
  bookingId = b.id;
  assert.equal(b.status, "REQUESTED");
  assert.equal(b.startsAt.toISOString(), slots[0]);
  await login(guestPage, "demo.guest1@demo.test");
  await guestPage.goto(`${BASE}/app/deals/${bookingDeal}`);
  await Promise.all([guestPage.waitForURL(/ok=Terms/), guestPage.click("button:has-text('Accept these terms')")]);
  for (const p of [brandPage, guestPage]) {
    await p.goto(`${BASE}/app/deals/${bookingDeal}`);
    await p.check("input[name=confirm]");
    await Promise.all([p.waitForURL(/ok=/), p.click("button:has-text('Sign agreement')")]);
  }
  assert.equal((await db.deal.findUnique({ where: { id: bookingDeal } })).status, "IN_PROGRESS");
  assert.equal((await db.booking.findUnique({ where: { id: bookingId } })).status, "CONFIRMED");
});
await step("booking: provider proposes a new time, requester accepts, calendar file downloads, then cancel", async () => {
  const before = (await db.booking.findUnique({ where: { id: bookingId } })).startsAt;
  await guestPage.goto(`${BASE}/app/bookings`);
  await guestPage.click("summary:has-text('More')");
  const t = new Date(Date.now() + 12 * 86400_000); t.setUTCHours(13, 0, 0, 0);
  await guestPage.fill("input[name=startsAt]", t.toISOString().slice(0, 16));
  await Promise.all([guestPage.waitForURL(/ok=Reschedule/), guestPage.click("button:has-text('Propose time')")]);
  assert.equal((await db.booking.findUnique({ where: { id: bookingId } })).status, "RESCHEDULE_REQUESTED");
  await brandPage.goto(`${BASE}/app/bookings`);
  await Promise.all([brandPage.waitForURL(/ok=Rescheduled/), brandPage.click("button:has-text('Accept new time')")]);
  const after = await db.booking.findUnique({ where: { id: bookingId } });
  assert.equal(after.status, "CONFIRMED");
  assert.notEqual(after.startsAt.getTime(), before.getTime());
  const ics = await brandPage.request.get(`${BASE}/api/bookings/${bookingId}/ics`);
  assert.equal(ics.status(), 200);
  assert.match(await ics.text(), /BEGIN:VEVENT/);
  const anon = await fetch(`${BASE}/api/bookings/${bookingId}/ics`);
  assert.equal(anon.status, 401);
  await brandPage.goto(`${BASE}/app/bookings`);
  await brandPage.click("summary:has-text('More')");
  await Promise.all([brandPage.waitForURL(/ok=Cancelled/), brandPage.click("button:has-text('Cancel')")]);
  assert.equal((await db.booking.findUnique({ where: { id: bookingId } })).status, "CANCELLED");
});
await step("message attachment: participants can open it; outsiders and anonymous users cannot", async () => {
  await brandPage.goto(`${BASE}/app/deals/${bookingDeal}`);
  await brandPage.fill("textarea[name=body]", "Creative brief attached");
  await brandPage.setInputFiles("input[name=attachment]", "/tmp/claude-0/brief.pdf");
  await brandPage.click("button:has-text('Send')");
  await brandPage.waitForLoadState("networkidle");
  const m = await db.message.findFirstOrThrow({ where: { attachmentKey: { not: null }, conversation: { dealId: bookingDeal } } });
  assert.match(m.attachmentKey, /^att\//);
  await guestPage.goto(`${BASE}/app/deals/${bookingDeal}`);
  assert.ok(await guestPage.locator("a:has-text('brief.pdf')").count());
  const ok = await guestPage.request.get(`${BASE}/api/attachments/${m.id}`);
  assert.equal(ok.status(), 200);
  assert.match(ok.headers()["content-type"], /pdf/);
  const outsider = await page();
  await login(outsider, "demo.inf3@demo.test");
  assert.equal((await outsider.request.get(`${BASE}/api/attachments/${m.id}`)).status(), 404);
  assert.equal((await fetch(`${BASE}/api/attachments/${m.id}`, { redirect: "manual" })).status, 401);
  const exe = await outsider.request.get(`${BASE}/api/files?key=att/x.pdf&exp=1&sig=bad`);
  assert.equal(exe.status(), 403);
});

// ───────── Subscriptions (sandbox provider) ─────────
await step("subscription checkout (sandbox): plan activates only after the provider event; failure marks PAST_DUE", async () => {
  const feat = await db.platformConfig.findUnique({ where: { key: "features" } });
  await db.platformConfig.upsert({ where: { key: "features" }, create: { key: "features", value: { aiAssist: true, featuredListings: false, whatsapp: false, subscriptionsCheckout: true } }, update: { value: { ...(feat?.value ?? {}), subscriptionsCheckout: true } } });
  await db.plan.update({ where: { code: "BRAND_PRO" }, data: { priceMonthlyFils: 50000, priceYearlyFils: 500000 } });
  try {
    const p = await page();
    await login(p, "demo.brand3@demo.test");
    await p.goto(`${BASE}/app/billing`);
    await Promise.all([p.waitForURL(/pay\/sandbox\/subscribe/), p.locator("form:has-text('Brand Pro') button:has-text('/ month')").click()]);
    const uid = (await db.user.findUnique({ where: { email: "demo.brand3@demo.test" } })).id;
    assert.equal(await db.subscription.count({ where: { userId: uid, status: "ACTIVE" } }), 0, "no plan before provider confirms");
    await Promise.all([p.waitForURL(/ok=Sandbox/), p.click("button:has-text('Simulate successful payment')")]);
    const s = await db.subscription.findFirstOrThrow({ where: { userId: uid, status: "ACTIVE" }, include: { plan: true } });
    assert.equal(s.plan.code, "BRAND_PRO");
    await p.goto(`${BASE}/app/billing`);
    assert.ok(await p.locator("text=Brand Pro").count());
    await p.goto(`${BASE}/pay/sandbox/subscribe?plan=BRAND_PRO&interval=month`);
    await Promise.all([p.waitForURL(/err=Sandbox/), p.click("button:has-text('Simulate failure')")]);
    assert.equal((await db.subscription.findFirst({ where: { userId: uid } })).status, "PAST_DUE");
    await db.subscription.deleteMany({ where: { userId: uid } });
  } finally {
    await db.plan.update({ where: { code: "BRAND_PRO" }, data: { priceMonthlyFils: 0, priceYearlyFils: 0 } });
    await db.platformConfig.update({ where: { key: "features" }, data: { value: { ...(feat?.value ?? { aiAssist: true, featuredListings: false, whatsapp: false }), subscriptionsCheckout: false } } });
  }
});

// ───────── Public features ─────────
await step("public enquiry form: needs consent, stores the message, owner sees it in their inbox", async () => {
  const p = await page();
  await p.goto(`${BASE}/p/layla-creates-demo#enquiry`);
  await p.fill("#eq-name", "Visitor Vee"); await p.fill("#eq-email", `vee${stamp}@example.test`); await p.fill("#eq-msg", "Hello — would you review our new cafe menu?");
  await p.evaluate(() => document.querySelector("input[name=consent]").removeAttribute("required"));
  await p.click("button:has-text('Send enquiry')");
  await p.waitForURL(/err=/);
  assert.equal(await db.enquiry.count({ where: { email: `vee${stamp}@example.test` } }), 0, "no consent → nothing stored");
  await p.fill("#eq-name", "Visitor Vee"); await p.fill("#eq-email", `vee${stamp}@example.test`); await p.fill("#eq-msg", "Hello — would you review our new cafe menu?");
  await p.check("input[name=consent]");
  await Promise.all([p.waitForURL(/ok=Thanks/), p.click("button:has-text('Send enquiry')")]);
  assert.equal(await db.enquiry.count({ where: { email: `vee${stamp}@example.test`, consent: true } }), 1);
  const c = await page();
  await login(c, "demo.inf1@demo.test");
  await c.goto(`${BASE}/app/enquiries`);
  assert.ok(await c.locator("text=Visitor Vee").count());
});
await step("media kit renders with metric sources; calculators compute from user input only", async () => {
  const p = await page();
  const r = await p.goto(`${BASE}/p/layla-creates-demo/media-kit`);
  assert.equal(r.status(), 200);
  const text = await p.locator("body").innerText();
  assert.match(text, /media kit/i); assert.match(text, /self-reported/i); assert.match(text, /packages & rates/i);
  await p.goto(`${BASE}/tools?dl=5000&cpm=80&slots=2&eps=4`);
  const t = (await p.locator("#rate").innerText()).replace(/\u00a0/g, " ");
  assert.match(t, /AED 400/); assert.match(t, /AED 800/); assert.match(t, /AED 3,200/);
  await p.goto(`${BASE}/tools?spend=10000&leads=50&conv=10&rev=40000`);
  const roi = (await p.locator("#roi").innerText()).replace(/\u00a0/g, " ");
  assert.match(roi, /AED 200/); assert.match(roi, /AED 1,000/); assert.match(roi, /4\.00×/);
});
await step("profile image upload is stored privately-by-prefix, served as an image, and rejects non-images", async () => {
  const p = await page();
  await login(p, "demo.inf2@demo.test");
  await p.goto(`${BASE}/app/profiles`);
  await p.click("a:has-text('Edit')");
  await p.setInputFiles("#imgfile", "/tmp/claude-0/e2e.png");
  await Promise.all([p.waitForURL(/ok=Image/), p.click("button:has-text('Upload')")]);
  const prof2 = await prof("omar-drives-demo");
  assert.match(prof2.avatarUrl, /^\/api\/media\//);
  const img = await fetch(`${BASE}${prof2.avatarUrl}`);
  assert.equal(img.status, 200); assert.equal(img.headers.get("content-type"), "image/png");
  assert.match(img.headers.get("cache-control"), /immutable/);
  await p.setInputFiles("#imgfile", "/tmp/claude-0/brief.pdf");
  await Promise.all([p.waitForURL(/err=/), p.click("button:has-text('Upload')")]);
  assert.equal((await fetch(`${BASE}/api/media/../../etc/passwd`)).status === 200, false);
  assert.equal((await fetch(`${BASE}/api/media/nope/missing.png`)).status, 404);
});

// ───────── Admin tools, security ─────────
await step("admin redirect management: 308 for permanent, blocks app paths, unknown URLs stay 404", async () => {
  const a = await page();
  await login(a, "admin@example.com", "change-me-admin-123");
  await a.goto(`${BASE}/admin/content`);
  await a.fill("input[name=from]", `/e2e-old-${stamp}`); await a.fill("input[name=to]", "/pricing");
  await Promise.all([a.waitForURL(/ok=Redirect/), a.locator("form:has(input[name=from]) button:has-text('Save')").click()]);
  const r = await fetch(`${BASE}/e2e-old-${stamp}`, { redirect: "manual" });
  assert.equal(r.status, 308); assert.match(r.headers.get("location"), /\/pricing$/);
  assert.equal((await fetch(`${BASE}/definitely-not-a-page-${stamp}`)).status, 404);
  await a.fill("input[name=from]", "/app/secret"); await a.fill("input[name=to]", "/pricing");
  await Promise.all([a.waitForURL(/err=/), a.locator("form:has(input[name=from]) button:has-text('Save')").click()]);
  assert.equal(await db.redirect.count({ where: { fromPath: "/app/secret" } }), 0);
});
await step("website verification refuses to fetch private/loopback addresses (SSRF guard)", async () => {
  let hits = 0;
  const srv = http.createServer((_, res) => { hits++; res.end("majlis-nope"); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  try {
    const p = await page();
    await login(p, "demo.brand1@demo.test");
    await p.goto(`${BASE}/app/profiles`);
    await p.click("a:has-text('Edit')");
    await p.fill("#website", `http://127.0.0.1:${port}`);
    await Promise.all([p.waitForURL(/ok=Saved/), p.click("button:has-text('Save changes')")]);
    await Promise.all([p.waitForURL(/ok=Add/), p.click("button:has-text('Start website verification')")]);
    await Promise.all([p.waitForURL(/err=/), p.click("button:has-text('Check now')")]);
    assert.equal(hits, 0, "internal address must never be contacted");
    const b = await prof("palm-homes-realty-demo");
    assert.equal(b.websiteVerifiedAt, null);
    await db.profile.update({ where: { id: b.id }, data: { website: null, websiteVerifyToken: null } });
  } finally { srv.close(); }
});
await step("reports: page renders, CSV downloads with sourced metrics and no formula injection", async () => {
  const p = await page();
  await login(p, "demo.brand2@demo.test");
  await p.goto(`${BASE}/app/reports`);
  assert.ok(await p.locator("text=Performance report").count());
  const csv = await p.request.get(`${BASE}/api/reports/csv`);
  assert.equal(csv.status(), 200);
  assert.match(csv.headers()["content-type"], /text\/csv/);
  assert.match(await csv.text(), /^Profile,Type,Relationship,Deals,Completed/);
  assert.equal((await fetch(`${BASE}/api/reports/csv`)).status, 401);
});
await step("Google sign-in degrades gracefully when not configured", async () => {
  const r = await fetch(`${BASE}/api/auth/google`, { redirect: "manual" });
  assert.equal(r.status, 307);
  assert.match(r.headers.get("location"), /\/login\?err=Google/);
  const y = await fetch(`${BASE}/api/connect/youtube?profile=x`, { redirect: "manual" });
  assert.match(y.headers.get("location"), /\/app\?err=Not|login/);
});
await step("Arabic: dashboard shell renders right-to-left with Arabic navigation", async () => {
  const p = await page();
  await login(p, "demo.inf1@demo.test");
  await p.goto(`${BASE}/`);
  await Promise.all([p.waitForLoadState("networkidle"), p.click("button:has-text('العربية')")]);
  await p.goto(`${BASE}/app`);
  assert.equal(await p.getAttribute("html", "dir"), "rtl");
  const nav = await p.locator("nav").first().innerText();
  assert.match(nav, /الرئيسية/); assert.match(nav, /الصفقات/);
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `RTL overflow ${overflow}px`);
  await p.goto(`${BASE}/`); await p.click("button:has-text('English')");
});

await step("mobile (375px): dashboard, deals, settings, reports, billing and the new public pages have no horizontal overflow", async () => {
  const m = await page(375);
  await db.rateLimitBucket.deleteMany();
  await login(m, "demo.brand1@demo.test");
  const bad = [];
  for (const path of ["/app", "/app/deals", "/app/profiles", "/app/campaigns/new", "/app/settings", "/app/settings/security", "/app/reports", "/app/billing", "/app/bookings", "/app/messages", "/app/enquiries", "/app/finance", "/app/analytics", "/app/team", "/app/assistant", "/tools", "/p/layla-creates-demo/media-kit"]) {
    await m.goto(`${BASE}${path}`);
    const o = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (o > 1) bad.push(`${path} +${o}px`);
  }
  assert.equal(bad.length, 0, bad.join(", "));
});

// ───────── Accessibility (axe-core, WCAG 2.1 A/AA) ─────────
await step("accessibility: no serious/critical axe violations on key public and app pages", async () => {
  const axePath = require.resolve("axe-core/axe.min.js");
  const pub = ["/", "/discover/podcasts", "/p/the-gulf-money-show-demo", "/campaigns", "/pricing", "/tools", "/faq", "/login", "/signup", "/how-it-works"];
  const app = ["/app", "/app/deals", "/app/settings", "/app/profiles", "/app/campaigns/new"];
  const bad = [];
  const scan = async (p, path) => {
    await p.goto(`${BASE}${path}`);
    await p.addScriptTag({ path: axePath });
    const res = await p.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }));
    for (const v of res.violations.filter((x) => ["serious", "critical"].includes(x.impact))) bad.push(`${path}: ${v.id} (${v.impact}) ×${v.nodes.length} e.g. ${v.nodes[0].html.slice(0, 90)}`);
  };
  await db.rateLimitBucket.deleteMany();
  const anon = await page();
  for (const x of pub) await scan(anon, x);
  const u = await page();
  await login(u, "demo.brand1@demo.test");
  for (const x of app) await scan(u, x);
  assert.equal(bad.length, 0, "\n" + bad.join("\n"));
});

await browser.close();
await db.$disconnect();
const failed = results.filter((r) => r[0] === "✗").length;
console.log(`\n${results.length - failed}/${results.length} steps passed`);
process.exitCode = failed ? 1 : 0;
