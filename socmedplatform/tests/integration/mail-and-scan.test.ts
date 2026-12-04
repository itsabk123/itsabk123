import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import net from "net";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { SMTPServer } = require("smtp-server");

const inbox: { from: string; to: string[]; data: string }[] = [];
let smtp: { listen(p: number, h: string, cb: () => void): void; close(cb: () => void): void };
let clam: net.Server;

beforeAll(async () => {
  smtp = new SMTPServer({
    authOptional: true, disabledCommands: ["STARTTLS"],
    onData(stream: NodeJS.ReadableStream, session: { envelope: { mailFrom: { address: string }; rcptTo: { address: string }[] } }, cb: () => void) {
      let data = "";
      stream.on("data", (c) => (data += c));
      stream.on("end", () => { inbox.push({ from: session.envelope.mailFrom.address, to: session.envelope.rcptTo.map((r) => r.address), data }); cb(); });
    },
  });
  await new Promise<void>((r) => smtp.listen(2526, "127.0.0.1", r));
  // Minimal clamd: replies FOUND if the streamed bytes contain the EICAR marker, otherwise OK.
  clam = net.createServer((sock) => {
    const chunks: Buffer[] = [];
    sock.on("data", (d) => {
      chunks.push(d);
      const all = Buffer.concat(chunks);
      if (all.length >= 4 && all.subarray(all.length - 4).equals(Buffer.alloc(4))) {
        sock.end(all.includes("EICAR-STANDARD-ANTIVIRUS-TEST-FILE") ? "stream: Eicar-Signature FOUND\0" : "stream: OK\0");
      }
    });
  });
  await new Promise<void>((r) => clam.listen(3311, "127.0.0.1", r));
  Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: "2526", EMAIL_FROM: "Majlis <no-reply@example.test>", CLAMD_HOST: "127.0.0.1", CLAMD_PORT: "3311", APP_SECRET: "test-secret-test-secret" });
});
afterAll(async () => { await new Promise<void>((r) => smtp.close(r)); clam.close(); });

describe("SMTP delivery", () => {
  it("delivers through the configured SMTP server", async () => {
    const { deliver, mailTransport } = await import("@/lib/mailer");
    expect(mailTransport()).toBe("smtp");
    const r = await deliver("creator@example.test", "Proposal received", "Hello there");
    expect(r.ok).toBe(true);
    expect(inbox).toHaveLength(1);
    expect(inbox[0].to).toEqual(["creator@example.test"]);
    expect(inbox[0].from).toBe("no-reply@example.test");
    expect(inbox[0].data).toMatch(/Subject: Proposal received/);
  });
  it("reports failure instead of throwing when the server is unreachable", async () => {
    process.env.SMTP_PORT = "2599";
    vi.resetModules(); // mailer caches its transporter per module instance
    const { deliver } = await import("@/lib/mailer");
    const r = await deliver("a@b.test", "x", "y");
    expect(r.ok).toBe(false);
    process.env.SMTP_PORT = "2526";
  });
});

describe("ClamAV scanning", () => {
  it("passes clean files and blocks infected ones", async () => {
    const { scanBuffer } = await import("@/lib/storage");
    expect(await scanBuffer(Buffer.from("%PDF-1.4 hello"))).toEqual({ clean: true });
    const bad = await scanBuffer(Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"));
    expect(bad?.clean).toBe(false);
  });
  it("fails closed when the scanner is down", async () => {
    process.env.CLAMD_PORT = "3399";
    const { scanBuffer } = await import("@/lib/storage");
    const r = await scanBuffer(Buffer.from("%PDF-1.4 hello"));
    expect(r?.clean).toBe(false);
    expect(r?.detail).toMatch(/scanner unavailable/);
    process.env.CLAMD_PORT = "3311";
  });
});
