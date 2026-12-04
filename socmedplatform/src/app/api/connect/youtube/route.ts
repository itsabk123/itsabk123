import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canActFor } from "@/lib/access";
import { authUrl, googleEnabled } from "@/lib/google";
import { randomToken, signValue } from "@/lib/crypto";

export async function GET(req: Request) {
  const profileId = new URL(req.url).searchParams.get("profile") ?? "";
  const user = await getCurrentUser();
  if (!user || !(await canActFor(user.id, profileId))) return NextResponse.redirect(new URL("/app?err=Not+authorised", req.url));
  const back = `/app/profiles/${profileId}/edit`;
  if (!googleEnabled()) return NextResponse.redirect(new URL(`${back}?err=YouTube+connection+is+not+configured+yet#audience`, req.url));
  const nonce = randomToken(12);
  const res = NextResponse.redirect(authUrl({ redirectPath: "/api/connect/youtube/callback", scope: "https://www.googleapis.com/auth/youtube.readonly", state: nonce }));
  res.cookies.set("mj_yt", signValue({ nonce, profileId, uid: user.id }, 600), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/connect", maxAge: 600 });
  return res;
}
