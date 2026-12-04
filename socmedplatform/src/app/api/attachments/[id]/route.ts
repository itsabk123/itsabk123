import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { canActFor } from "@/lib/access";
import { signedUrl } from "@/lib/storage";

/** Message attachments are private to the conversation: access is checked per request, then a 5-minute signed URL is issued. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Unauthorised", { status: 401 });
  const m = await db.message.findUnique({ where: { id }, include: { conversation: { include: { participants: true } } } });
  if (!m?.attachmentKey) return new NextResponse("Not found", { status: 404 });
  let allowed = false;
  for (const p of m.conversation.participants) if (await canActFor(user.id, p.profileId, false)) { allowed = true; break; }
  if (!allowed) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(new URL(await signedUrl(m.attachmentKey, 300), process.env.APP_URL ?? _.url));
}
