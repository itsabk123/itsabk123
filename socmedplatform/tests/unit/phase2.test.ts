import { describe, expect, it } from "vitest";
import { base32Encode, backupCodes, generateSecret, totpAt, verifyTotp, otpauthUri } from "@/lib/totp";
import { decryptField, encryptField, readSigned, signValue } from "@/lib/crypto";
import { negotiationHint, summarize } from "@/lib/market";
import { isPrivateIp } from "@/lib/safe-fetch";
import { csvCell, parseRange, reportToCsv } from "@/lib/reports";
import { normalisePhone } from "@/lib/whatsapp";
import { sniff } from "@/lib/storage";

describe("TOTP (RFC 6238)", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  it("matches the official test vectors (6-digit truncation)", () => {
    expect(totpAt(secret, 59_000)).toBe("287082");
    expect(totpAt(secret, 1_111_111_109_000)).toBe("081804");
    expect(totpAt(secret, 1_234_567_890_000)).toBe("005924");
  });
  it("accepts ±1 step of drift but not more, and rejects malformed codes", () => {
    const now = 1_700_000_000_000;
    expect(verifyTotp(secret, totpAt(secret, now), now)).toBe(true);
    expect(verifyTotp(secret, totpAt(secret, now - 30_000), now)).toBe(true);
    expect(verifyTotp(secret, totpAt(secret, now - 120_000), now)).toBe(false);
    expect(verifyTotp(secret, "12345", now)).toBe(false);
    expect(verifyTotp(secret, "abcdef", now)).toBe(false);
  });
  it("generates unique secrets, otpauth URIs and backup codes", () => {
    expect(generateSecret()).not.toBe(generateSecret());
    expect(otpauthUri("ABC", "a@b.com", "Majlis")).toMatch(/^otpauth:\/\/totp\/Majlis:a%40b\.com\?secret=ABC/);
    const c = backupCodes();
    expect(new Set(c).size).toBe(8);
    expect(c[0]).toMatch(/^[0-9a-f]{5}-[0-9a-f]{5}$/);
  });
});

describe("field encryption & signed values", () => {
  it("round-trips and detects tampering", () => {
    const blob = encryptField("JBSWY3DPEHPK3PXP");
    expect(blob).not.toContain("JBSWY3DP");
    expect(decryptField(blob)).toBe("JBSWY3DPEHPK3PXP");
    const parts = blob.split(".");
    parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("AA") ? "BB" : "AA");
    expect(() => decryptField(parts.join("."))).toThrow();
  });
  it("signed values verify, expire and reject tampering", () => {
    const v = signValue({ uid: "u1" }, 60);
    expect(readSigned<{ uid: string }>(v)?.uid).toBe("u1");
    expect(readSigned(signValue({ uid: "u1" }, -5))).toBeNull();
    const [body, sig] = v.split(".");
    const forged = Buffer.from(Buffer.from(body, "base64url").toString().replace("u1", "u2")).toString("base64url");
    expect(readSigned(`${forged}.${sig}`)).toBeNull(); // payload changed, signature no longer matches
    expect(readSigned(`${body}.${sig.slice(0, -1)}${sig.endsWith("a") ? "b" : "a"}`)).toBeNull();
    expect(readSigned(undefined)).toBeNull();
  });
});

describe("market pricing", () => {
  it("refuses to summarise fewer than 3 listings", () => {
    expect(summarize([100, 200])).toBeNull();
    expect(summarize([100, 200, 900])).toEqual({ n: 3, min: 100, median: 200, max: 900 });
    expect(summarize([100, 200, 300, 400])?.median).toBe(250);
  });
  it("gives cautious, data-based hints", () => {
    const stats = summarize([200000, 250000, 300000])!;
    expect(negotiationHint(255000, stats, "payer")).toMatch(/within 10%/);
    expect(negotiationHint(500000, stats, "payer")).toMatch(/above the median of 3/);
    expect(negotiationHint(100000, stats, "payee")).toMatch(/underpricing/);
    expect(negotiationHint(100000, null, "payee")).toBeNull();
  });
});

describe("SSRF guard", () => {
  it("flags private, loopback and metadata addresses", () => {
    for (const ip of ["127.0.0.1", "10.0.0.5", "172.16.3.4", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) expect(isPrivateIp(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "2606:4700:4700::1111"]) expect(isPrivateIp(ip), ip).toBe(false);
  });
});

describe("reports", () => {
  it("neutralises spreadsheet formula injection and quotes commas", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+1 call")).toBe("'+1 call");
    expect(csvCell("a,b")).toBe('"a,b"');
  });
  it("builds CSV with source labels", () => {
    const csv = reportToCsv([{ profileId: "p", name: "Brand, Inc", type: "BRAND", client: "Own profile", deals: 2, completed: 1, spendFils: 150000, earnedFils: 0, clicks: 12, metrics: [{ key: "leads", source: "ADVERTISER_REPORTED", total: 5 }] }]);
    expect(csv.split("\n")[1]).toContain('"Brand, Inc"');
    expect(csv).toContain("1500.00");
    expect(csv).toContain("leads=5 [ADVERTISER_REPORTED]");
  });
  it("parses date ranges with a sensible default", () => {
    const r = parseRange("2026-01-01", "2026-01-31");
    expect(r.start.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(r.end.toISOString()).toBe("2026-01-31T23:59:59.000Z");
    expect(parseRange().end.getTime() - parseRange().start.getTime()).toBeGreaterThan(29 * 86400_000);
  });
});

describe("phone & file sniffing", () => {
  it("normalises UAE phone formats", () => {
    expect(normalisePhone("+971 50 123 4567")).toBe("971501234567");
    expect(normalisePhone("0501234567")).toBe("971501234567");
    expect(normalisePhone("00971501234567")).toBe("971501234567");
    expect(normalisePhone("abc")).toBeNull();
  });
  it("identifies files by content, not by name", () => {
    expect(sniff(Buffer.from("%PDF-1.7"))).toBe("application/pdf");
    expect(sniff(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBe("image/png");
    expect(sniff(Buffer.from("<script>alert(1)</script>"))).toBeNull();
    expect(sniff(Buffer.from("MZ\u0090\u0000"))).toBeNull();
  });
});

import { isPushEndpoint } from "@/lib/push";
describe("push endpoint allowlist", () => {
  it("accepts real browser push services only", () => {
    for (const ok of ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/Q1", "https://wns2-par02p.notify.windows.com/w/?token=x"]) expect(isPushEndpoint(ok), ok).toBe(true);
    for (const bad of ["http://fcm.googleapis.com/x", "https://169.254.169.254/latest", "https://evil.example.com/fcm.googleapis.com", "https://fcm.googleapis.com.evil.com/x", "https://localhost:8443/x", "https://fcm.googleapis.com:8443/x", "not a url"]) expect(isPushEndpoint(bad), bad).toBe(false);
  });
});

import { parseAedStrict, MAX_AED } from "@/lib/money";
import { jsonLd } from "@/lib/jsonld";
import { UserError, safeMessage } from "@/lib/errors";

describe("strict money input", () => {
  it("accepts clean amounts and empty, rejects everything else with a message", () => {
    expect(parseAedStrict("2,500")).toEqual({ fils: 250000, error: null });
    expect(parseAedStrict("2500.5")).toEqual({ fils: 250050, error: null });
    expect(parseAedStrict("")).toEqual({ fils: null, error: null });
    expect(parseAedStrict(null)).toEqual({ fils: null, error: null });
    for (const bad of ["-5", "abc", "1e308", "0.001", "12.345", "10 000 000.01", String(MAX_AED + 1), "NaN", "Infinity", "٣٠٠"]) expect(parseAedStrict(bad).error, bad).toBeTruthy();
    expect(parseAedStrict(String(MAX_AED)).error).toBeNull();
  });
  it("the maximum amount stays far below the 32-bit database limit", () => {
    expect(MAX_AED * 100).toBeLessThan(2_147_483_647 / 2);
  });
});

describe("JSON-LD output is inert in HTML", () => {
  it("escapes script breakouts, tags and JS line separators but stays valid JSON", () => {
    const evil = { name: "</script><script>alert(1)</script>", d: "<!--", e: "  ", amp: "a&b" };
    const out = jsonLd(evil);
    expect(out).not.toMatch(/[<>&]/);
    expect(out).not.toContain(" ");
    expect(JSON.parse(out)).toEqual(evil); // round-trips exactly
  });
});

describe("error exposure", () => {
  it("shows UserError text but hides internal errors behind a generic message", () => {
    expect(safeMessage(new UserError("Choose a rating"))).toBe("Choose a rating");
    const spy = console.error; console.error = () => {};
    try {
      expect(safeMessage(new Error("Invalid `prisma.proposal.create()` invocation: ConnectorError"))).toBe("Something went wrong. Please try again.");
      expect(safeMessage("weird", "custom fallback")).toBe("custom fallback");
    } finally { console.error = spy; }
  });
});
