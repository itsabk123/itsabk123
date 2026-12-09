import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { canActFor } from "@/lib/access";
import { exchangeCode, fetchOwnChannel } from "@/lib/google";
import { readSigned } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { refreshProfileStats } from "@/lib/profile-stats";

/** Ownership is proven by Google itself: we only ever read the channel of the account that just signed in. Tokens are discarded. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const st = readSigned<{ nonce: string; profileId: string; uid: string }>(req.headers.get("cookie")?.match(/mj_yt=([^;]+)/)?.[1]);
  const user = await getCurrentUser();
  const done = (pid: string, key: "ok" | "err", msg: string) => NextResponse.redirect(new URL(`/app/profiles/${pid}/edit?${key}=${encodeURIComponent(msg)}#audience`, req.url));
  if (!st || !user || st.uid !== user.id || st.nonce !== u.searchParams.get("state") || !u.searchParams.get("code")) return NextResponse.redirect(new URL("/app?err=YouTube+connection+failed", req.url));
  if (!(await canActFor(user.id, st.profileId))) return NextResponse.redirect(new URL("/app?err=Not+authorised", req.url));
  try {
    const tok = await exchangeCode(u.searchParams.get("code")!, "/api/connect/youtube/callback");
    const ch = await fetchOwnChannel(tok.access_token);
    if (!ch) return done(st.profileId, "err", "No YouTube channel found on that Google account.");
    const handle = (ch.customUrl ?? ch.title).replace(/^@/, "").slice(0, 80);
    // A channel can be attached to one profile only — blocks claiming someone else's verified channel.
    const taken = await db.socialAccount.findFirst({ where: { platform: "YOUTUBE", externalId: ch.id, profileId: { not: st.profileId } } });
    if (taken) return done(st.profileId, "err", "That channel is already connected to another profile.");
    const data = { externalId: ch.id, url: `https://www.youtube.com/channel/${ch.id}`, followers: ch.subscribers, avgViews: ch.videos > 0 ? Math.round(ch.views / ch.videos) : null, source: "API_VERIFIED" as const, verifiedAt: new Date() };
    await db.socialAccount.upsert({ where: { profileId_platform_handle: { profileId: st.profileId, platform: "YOUTUBE", handle } }, create: { profileId: st.profileId, platform: "YOUTUBE", handle, ...data }, update: data });
    await refreshProfileStats(st.profileId);
    await audit(user.id, "social.youtube_verified", { type: "Profile", id: st.profileId }, { channel: ch.id });
    return done(st.profileId, "ok", `YouTube channel “${ch.title}” connected and verified.`);
  } catch {
    return done(st.profileId, "err", "Couldn't read your YouTube channel. Please try again.");
  }
}
