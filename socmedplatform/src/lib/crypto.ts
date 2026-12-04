import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";

export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function secret() {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 16) {
    if (process.env.NODE_ENV === "production") throw new Error("APP_SECRET must be set (16+ chars) in production");
    return "dev-only-insecure-secret";
  }
  return s;
}
export const hmac = (payload: string, key = secret()) => createHmac("sha256", key).update(payload).digest("hex");

export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

// ── Encryption at rest for small secrets (e.g. TOTP seeds). AES-256-GCM, key derived from APP_SECRET. ──
import { createCipheriv, createDecipheriv, scryptSync } from "crypto";
const encKey = () => scryptSync(secret(), "majlis-field-encryption", 32);
export function encryptField(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", encKey(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${enc.toString("base64url")}`;
}
export function decryptField(blob: string) {
  const [v, iv, tag, data] = blob.split(".");
  if (v !== "v1") throw new Error("bad format");
  const d = createDecipheriv("aes-256-gcm", encKey(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}

// ── Signed, expiring values for short-lived cookies (OAuth state, pending-2FA). ──
export function signValue(payload: Record<string, unknown>, ttlSec: number) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec })).toString("base64url");
  return `${body}.${hmac(`signed:${body}`)}`;
}
export function readSigned<T extends Record<string, unknown>>(value: string | undefined | null): (T & { exp: number }) | null {
  if (!value) return null;
  const [body, sig] = value.split(".");
  if (!body || !sig || !safeEqual(hmac(`signed:${body}`), sig)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString());
    return p.exp > Date.now() / 1000 ? p : null;
  } catch {
    return null;
  }
}
