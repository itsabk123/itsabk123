import "server-only";
import { mkdir, readFile, writeFile } from "fs/promises";
import net from "net";
import path from "path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { hmac, randomToken, safeEqual } from "./crypto";
import { UserError } from "./errors";

/**
 * File storage with two drivers, chosen by environment:
 *  - S3-compatible (AWS S3, Cloudflare R2, Backblaze, MinIO): set S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY
 *    (+ S3_ENDPOINT for R2/others, S3_REGION). Required on serverless hosts such as Vercel (read-only disk).
 *  - Local disk (STORAGE_DIR): development and single-server deployments.
 * Private documents are only reachable through short-lived signed URLs issued after an authorisation check.
 * Public images (avatars/covers) live under the "pub/" prefix and are served by /api/media with long cache headers.
 */
const ALLOWED: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const s3Enabled = () => !!(process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY);
export const storageDriver = () => (s3Enabled() ? "s3" : "local");

let _s3: S3Client | null = null;
function s3() {
  _s3 ??= new S3Client({
    region: process.env.S3_REGION ?? "auto",
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: !!process.env.S3_ENDPOINT && process.env.S3_FORCE_PATH_STYLE !== "0",
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID!, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! },
  });
  return _s3;
}
const ROOT = () => path.resolve(process.env.STORAGE_DIR ?? "./storage");

export function sniff(buf: Buffer): string | null {
  if (buf.subarray(0, 4).toString() === "%PDF") return "application/pdf";
  if (buf[0] === 0x89 && buf.subarray(1, 4).toString() === "PNG") return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8) return "image/jpeg";
  if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return null;
}

/** ClamAV (clamd) INSTREAM scan. Enabled by CLAMD_HOST (+ CLAMD_PORT, default 3310). Fails closed when enabled. */
export function scanBuffer(buf: Buffer): Promise<{ clean: boolean; detail?: string } | null> {
  const host = process.env.CLAMD_HOST;
  if (!host) return Promise.resolve(null);
  return new Promise((resolve) => {
    const sock = net.connect({ host, port: Number(process.env.CLAMD_PORT ?? 3310) });
    let out = "";
    const fail = (detail: string) => resolve({ clean: false, detail });
    sock.setTimeout(15000, () => { sock.destroy(); fail("scan timeout"); });
    sock.on("error", (e) => fail(`scanner unavailable: ${e.message}`));
    sock.on("data", (d) => (out += d.toString()));
    sock.on("close", () => {
      const reply = out.replace(/\0/g, "").trim(); // zINSTREAM replies are NUL-terminated
      if (/: OK$/.test(reply)) resolve({ clean: true });
      else fail(reply || "no scanner response");
    });
    sock.write("zINSTREAM\0");
    for (let i = 0; i < buf.length; i += 65536) {
      const chunk = buf.subarray(i, i + 65536);
      const len = Buffer.alloc(4);
      len.writeUInt32BE(chunk.length);
      sock.write(Buffer.concat([len, chunk]));
    }
    sock.write(Buffer.alloc(4));
  });
}

async function write(key: string, buf: Buffer, mime: string) {
  if (s3Enabled()) {
    await s3().send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: key, Body: buf, ContentType: mime, CacheControl: key.startsWith("pub/") ? "public, max-age=31536000, immutable" : "private, no-store" }));
    return;
  }
  if (process.env.VERCEL) throw new Error("File storage isn't configured on this host. Set S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY (e.g. Cloudflare R2).") /* operator error: logged, generic message shown */;
  const full = path.join(ROOT(), key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, buf, { mode: 0o600 });
}

async function readAny(key: string): Promise<Buffer> {
  if (s3Enabled()) {
    const r = await s3().send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: key }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }
  const full = path.resolve(ROOT(), key);
  if (!full.startsWith(ROOT() + path.sep)) throw new Error("Invalid key");
  return readFile(full);
}

type Opts = { imagesOnly?: boolean; maxBytes?: number };

export async function putFile(file: File, prefix: string, opts: Opts = {}) {
  const max = opts.maxBytes ?? MAX_UPLOAD_BYTES;
  if (file.size === 0) throw new UserError("Empty file");
  if (file.size > max) throw new UserError(`File is larger than ${Math.round(max / 1024 / 1024)} MB`);
  const buf = Buffer.from(await file.arrayBuffer());
  const mime = sniff(buf); // trust content, not the client-provided type or extension
  if (!mime || !ALLOWED[mime] || (opts.imagesOnly && mime === "application/pdf")) throw new UserError(opts.imagesOnly ? "Only PNG, JPG or WEBP images are accepted" : "Only PDF, PNG, JPG or WEBP files are accepted");
  const scan = await scanBuffer(buf);
  if (scan && !scan.clean) throw new UserError("File rejected by security scan");
  const key = `${prefix.replace(/[^a-z0-9/-]/gi, "")}/${randomToken(16)}.${ALLOWED[mime]}`;
  await write(key, buf, mime);
  return { key, mime, size: buf.length, name: file.name.slice(0, 120) };
}

export const getFile = readAny;

export async function deleteFile(key: string) {
  try {
    if (s3Enabled()) await s3().send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: key }));
  } catch {}
}

/** Short-lived access URL for a private file. S3 → presigned URL; local → HMAC-signed /api/files URL. */
export async function signedUrl(key: string, ttlSec = 300): Promise<string> {
  if (s3Enabled()) return getSignedUrl(s3(), new GetObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: key }), { expiresIn: ttlSec });
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `/api/files?key=${encodeURIComponent(key)}&exp=${exp}&sig=${hmac(`${key}:${exp}`)}`;
}

export function verifySignedUrl(key: string, exp: string, sig: string) {
  if (!key || !exp || !sig) return false;
  if (Number(exp) < Date.now() / 1000) return false;
  return safeEqual(hmac(`${key}:${exp}`), sig);
}

export const publicMediaUrl = (key: string) => `/api/media/${key.replace(/^pub\//, "")}`;
