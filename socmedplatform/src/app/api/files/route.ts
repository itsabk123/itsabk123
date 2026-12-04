import { NextResponse } from "next/server";
import { getFile, sniff, verifySignedUrl } from "@/lib/storage";
import { db } from "@/lib/db";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const key = u.searchParams.get("key") ?? "";
  if (!verifySignedUrl(key, u.searchParams.get("exp") ?? "", u.searchParams.get("sig") ?? "")) return new NextResponse("Link expired", { status: 403 });
  const doc = await db.verificationDocument.findFirst({ where: { storageKey: key } });
  const att = doc ? null : await db.message.findFirst({ where: { attachmentKey: key } });
  if (!doc && !att) return new NextResponse("Not found", { status: 404 });
  const buf = await getFile(key);
  const mime = doc?.mimeType ?? sniff(buf) ?? "application/octet-stream";
  const fileName = doc?.fileName ?? att?.attachmentName ?? "attachment";
  return new NextResponse(new Uint8Array(buf), {
    headers: { "Content-Type": mime, "Content-Disposition": `inline; filename="${fileName.replace(/[^\w.-]/g, "_")}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
