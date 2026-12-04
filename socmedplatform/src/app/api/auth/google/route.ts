import { NextResponse } from "next/server";
import { authUrl, googleEnabled } from "@/lib/google";
import { randomToken, signValue } from "@/lib/crypto";

export async function GET(req: Request) {
  if (!googleEnabled()) return NextResponse.redirect(new URL("/login?err=Google+sign-in+is+not+configured", req.url));
  const next = new URL(req.url).searchParams.get("next") ?? "";
  const nonce = randomToken(12);
  const res = NextResponse.redirect(authUrl({ redirectPath: "/api/auth/google/callback", scope: "openid email profile", state: nonce }));
  res.cookies.set("mj_oauth", signValue({ nonce, next: next.startsWith("/") && !next.startsWith("//") ? next : "" }, 600), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/auth", maxAge: 600 });
  return res;
}
