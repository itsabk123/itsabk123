import { NextResponse } from "next/server";
import { getFile, sniff } from "@/lib/storage";

/** Public images only: strictly the "pub/" prefix, content type from the bytes. */
export async function GET(_: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key } = await params;
  const full = `pub/${key.join("/")}`;
  if (key.some((k) => k === ".." || k.includes("\\")) || !/^[\w./-]+$/.test(full)) return new NextResponse("Not found", { status: 404 });
  try {
    const buf = await getFile(full);
    const mime = sniff(buf);
    if (!mime || mime === "application/pdf") return new NextResponse("Not found", { status: 404 });
    return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": mime, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" } });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
