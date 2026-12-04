import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { exchangeCode, readIdToken } from "@/lib/google";
import { hashPassword } from "@/lib/auth";
import { randomToken, readSigned } from "@/lib/crypto";
import { audit, track } from "@/lib/audit";
import { rateLimit } from "@/lib/rate-limit";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const fail = (m: string) => NextResponse.redirect(new URL(`/login?err=${encodeURIComponent(m)}`, req.url));
  const state = readSigned<{ nonce: string; next: string }>(req.headers.get("cookie")?.match(/mj_oauth=([^;]+)/)?.[1]);
  if (!state || state.nonce !== u.searchParams.get("state") || !u.searchParams.get("code")) return fail("Google sign-in failed. Please try again.");
  if (!(await rateLimit(`google:${req.headers.get("x-forwarded-for") ?? "ip"}`, 20, 900))) return fail("Too many attempts.");
  try {
    const tok = await exchangeCode(u.searchParams.get("code")!, "/api/auth/google/callback");
    const c = readIdToken(tok.id_token ?? "");
    if (!c.email || !c.email_verified) return fail("Your Google email isn't verified.");
    const email = c.email.toLowerCase();
    let user = await db.user.findUnique({ where: { googleSub: c.sub } });
    if (!user) {
      const byEmail = await db.user.findUnique({ where: { email } });
      if (byEmail) user = await db.user.update({ where: { id: byEmail.id }, data: { googleSub: c.sub, emailVerifiedAt: byEmail.emailVerifiedAt ?? new Date() } });
      else {
        user = await db.user.create({ data: { email, name: c.name ?? email.split("@")[0], passwordHash: await hashPassword(randomToken(24)), googleSub: c.sub, emailVerifiedAt: new Date(), referralCode: randomToken(6).replace(/[-_]/g, "x") } });
        await track("signup", user.id, { via: "google" });
      }
    }
    if (user.status !== "ACTIVE") return fail("This account is suspended.");
    await createSession(user.id);
    await audit(user.id, "auth.login", { type: "User", id: user.id }, { via: "google" });
    const res = NextResponse.redirect(new URL(state.next || "/app", req.url));
    res.cookies.delete({ name: "mj_oauth", path: "/api/auth" });
    return res;
  } catch {
    return fail("Google sign-in failed. Please try again.");
  }
}
