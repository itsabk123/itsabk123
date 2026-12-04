import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { isPushEndpoint, pushEnabled } from "@/lib/push";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !pushEnabled()) return NextResponse.json({ error: "unavailable" }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | null;
  if (!b?.endpoint || !b.keys?.p256dh || !b.keys.auth || !isPushEndpoint(b.endpoint) || (await db.pushSubscription.count({ where: { userId: user.id } })) >= 10) return NextResponse.json({ error: "bad request" }, { status: 400 });
  await db.pushSubscription.upsert({ where: { endpoint: b.endpoint }, create: { userId: user.id, endpoint: b.endpoint, p256dh: b.keys.p256dh, auth: b.keys.auth }, update: { userId: user.id, p256dh: b.keys.p256dh, auth: b.keys.auth } });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { endpoint?: string } | null;
  if (b?.endpoint) await db.pushSubscription.deleteMany({ where: { endpoint: b.endpoint, userId: user.id } });
  return NextResponse.json({ ok: true });
}
