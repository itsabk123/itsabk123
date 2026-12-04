// Deployment self-check: `npm run doctor`. Reads .env (or the real environment) and tells you what is missing or unsafe.
// Never prints secret values.
import fs from "node:fs";
import net from "node:net";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

if (fs.existsSync(".env")) for (const l of fs.readFileSync(".env", "utf8").split("\n")) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"#]*)"?/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].trim(); }
const e = process.env;
const rows = [];
const add = (level, name, msg) => rows.push([level, name, msg]);
const prod = e.NODE_ENV === "production" || (e.APP_URL ?? "").startsWith("https://");

e.DATABASE_URL ? add("ok", "DATABASE_URL", "set") : add("fail", "DATABASE_URL", "missing — PostgreSQL connection string required");
if (e.DATABASE_URL && !/^postgres(ql)?:\/\//.test(e.DATABASE_URL)) add("fail", "DATABASE_URL", "must start with postgresql:// (MySQL is not supported)");
(e.APP_URL ?? "").startsWith("http") ? add("ok", "APP_URL", e.APP_URL) : add("fail", "APP_URL", "missing — the public address, e.g. https://staging.example.com");
if (prod && !(e.APP_URL ?? "").startsWith("https://")) add("fail", "APP_URL", "must be https:// in production (login cookies are Secure)");
!e.APP_SECRET ? add("fail", "APP_SECRET", "missing — 32+ random characters") : e.APP_SECRET.length < 32 || /change-me|dev-only|secret/i.test(e.APP_SECRET) ? add(prod ? "fail" : "warn", "APP_SECRET", "too short or a placeholder — generate with: openssl rand -base64 32") : add("ok", "APP_SECRET", "set");
!e.CRON_SECRET ? add("warn", "CRON_SECRET", "missing — scheduled jobs (/api/jobs) will refuse to run") : add("ok", "CRON_SECRET", "set");
const pp = e.PAYMENT_PROVIDER ?? "sandbox";
if (pp === "sandbox") add(prod && e.ALLOW_SANDBOX_PAYMENTS !== "1" ? "warn" : "ok", "PAYMENT_PROVIDER", prod && e.ALLOW_SANDBOX_PAYMENTS !== "1" ? "sandbox is disabled in production — checkout will error until you set stripe (or ALLOW_SANDBOX_PAYMENTS=1 for staging)" : "sandbox (test mode, no real money)");
else if (pp === "stripe") { e.STRIPE_SECRET_KEY && e.STRIPE_WEBHOOK_SECRET ? add("ok", "PAYMENT_PROVIDER", "stripe") : add("fail", "PAYMENT_PROVIDER", "stripe needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET"); }
else add("fail", "PAYMENT_PROVIDER", `unknown provider "${pp}"`);
if (prod && pp === "sandbox" && e.ALLOW_SANDBOX_PAYMENTS === "1") add("warn", "ALLOW_SANDBOX_PAYMENTS", "on — fine for staging, never for a live site");
e.SMTP_HOST ? add("ok", "Email", `SMTP via ${e.SMTP_HOST}`) : e.RESEND_API_KEY ? add("ok", "Email", "Resend") : add("warn", "Email", "no transport — emails are only logged (verification & reset links appear in Admin → Audit & system)");
e.S3_BUCKET && e.S3_ACCESS_KEY_ID && e.S3_SECRET_ACCESS_KEY ? add("ok", "File storage", `S3-compatible bucket ${e.S3_BUCKET}`) : e.VERCEL ? add("fail", "File storage", "Vercel has a read-only disk — set S3_BUCKET / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY") : add("warn", "File storage", "local disk — fine for one server, not for serverless/multiple instances");
if (prod && e.REQUIRE_ADMIN_2FA !== "1") add("warn", "REQUIRE_ADMIN_2FA", "recommended: set to 1 so admins must use two-step login");
e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET ? add("ok", "Google OAuth", "configured") : add("info", "Google OAuth", "not configured (optional: Google sign-in, YouTube verification)");
e.VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY ? add("ok", "Web push", "configured") : add("info", "Web push", "not configured (optional)");
e.WHATSAPP_TOKEN ? add("ok", "WhatsApp", "configured") : add("info", "WhatsApp", "not configured (optional)");
e.ANTHROPIC_API_KEY ? add("ok", "AI assistant", "Claude API") : add("info", "AI assistant", "using built-in templates (optional)");

let dbOk = null;
if (e.DATABASE_URL && /^postgres/.test(e.DATABASE_URL)) {
  try {
    const u = new URL(e.DATABASE_URL);
    await new Promise((res, rej) => { const s = net.connect({ host: u.hostname, port: Number(u.port || 5432), timeout: 4000 }, () => { s.end(); res(); }); s.on("error", rej); s.on("timeout", () => rej(new Error("timeout"))); });
    const { PrismaClient } = require("@prisma/client");
    const db = new PrismaClient();
    const n = await db.$queryRaw`SELECT count(*)::int AS n FROM "Plan"`.catch(() => null);
    await db.$disconnect();
    dbOk = n ? (n[0].n > 0 ? "ok" : "empty") : "no-tables";
  } catch (err) { dbOk = `unreachable (${err.message})`; }
  dbOk === "ok" ? add("ok", "Database", "connected, migrated and seeded") : dbOk === "empty" ? add("warn", "Database", "connected but not seeded — run: npm run db:seed") : dbOk === "no-tables" ? add("fail", "Database", "connected but tables are missing — run: npm run db:deploy") : add("fail", "Database", dbOk);
}
const icon = { ok: "✓", warn: "!", fail: "✗", info: "·" };
for (const [l, n, m] of rows) console.log(`${icon[l]} ${n.padEnd(22)} ${m}`);
const fails = rows.filter((r) => r[0] === "fail").length, warns = rows.filter((r) => r[0] === "warn").length;
console.log(`\n${fails ? `${fails} problem(s) to fix` : "Ready"}${warns ? `, ${warns} warning(s)` : ""}.`);
process.exitCode = fails ? 1 : 0;
