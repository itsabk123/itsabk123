import { db } from "@/lib/db";
import { PageHeader, Stat } from "@/components/ui";
import { formatDateTime } from "@/lib/time";
import { storageDriver } from "@/lib/storage";
import { mailTransport } from "@/lib/mailer";
import { googleEnabled } from "@/lib/google";
import { whatsappEnabled } from "@/lib/whatsapp";
import { pushEnabled } from "@/lib/push";
import { requireAdmin } from "@/lib/auth";

export default async function Audit({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireAdmin(["ADMIN"]); // least privilege: the layout only checks "any staff"
  const sp = await searchParams;
  const [logs, emails, emailStats, health] = await Promise.all([
    db.auditLog.findMany({ where: sp.action ? { action: { startsWith: sp.action } } : {}, include: { actor: { select: { email: true } } }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.emailOutbox.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
    db.emailOutbox.groupBy({ by: ["status"], _count: true }),
    db.$queryRaw<{ ok: number }[]>`SELECT 1 AS ok`.then(() => "OK").catch(() => "DOWN"),
  ]);
  return (
    <div className="space-y-8">
      <PageHeader title="Audit & system" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Database" value={health} />
        <Stat label="Email" value={mailTransport() === "none" ? "Log only" : mailTransport().toUpperCase()} note={mailTransport() === "none" ? "No emails are delivered — set SMTP_* or RESEND_API_KEY" : emailStats.map((e) => `${e.status.toLowerCase()} ${e._count}`).join(" · ")} />
        <Stat label="Payments" value={process.env.PAYMENT_PROVIDER ?? "sandbox"} note={(process.env.PAYMENT_PROVIDER ?? "sandbox") === "sandbox" ? "Test mode — no real money" : "Live provider"} />
        <Stat label="File storage" value={storageDriver() === "s3" ? "S3 / R2" : "Local disk"} note={storageDriver() === "local" ? "Single server only" : undefined} />
        <Stat label="Virus scanning" value={process.env.CLAMD_HOST ? "ClamAV" : "Off"} />
        <Stat label="AI assistant" value={process.env.ANTHROPIC_API_KEY ? "Claude API" : "Templates"} />
        <Stat label="Google sign-in / YouTube" value={googleEnabled() ? "On" : "Off"} />
        <Stat label="WhatsApp / Push" value={`${whatsappEnabled() ? "On" : "Off"} / ${pushEnabled() ? "On" : "Off"}`} />
        <Stat label="Admin 2FA required" value={process.env.REQUIRE_ADMIN_2FA === "1" ? "Yes" : "No"} note={process.env.REQUIRE_ADMIN_2FA === "1" ? undefined : "Set REQUIRE_ADMIN_2FA=1 in production"} />
        <Stat label="Cron secret" value={process.env.CRON_SECRET ? "Set" : "Missing"} note="Needed for scheduled jobs" />
        <Stat label="Analytics" value={process.env.NEXT_PUBLIC_GA_ID || process.env.NEXT_PUBLIC_POSTHOG_KEY ? "Consent-gated" : "Off"} />
        <Stat label="App URL" value={(process.env.APP_URL ?? "").replace(/^https?:\/\//, "") || "not set"} />
      </div>
      <section>
        <form className="mb-3 flex gap-2"><input name="action" defaultValue={sp.action} className="input !w-64" placeholder="Filter by action prefix, e.g. payout" /><button className="btn-secondary">Filter</button></form>
        <div className="card overflow-x-auto"><table className="table">
          <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
          <tbody>{logs.map((l) => <tr key={l.id}><td className="whitespace-nowrap text-muted">{formatDateTime(l.createdAt)}</td><td>{l.actor?.email ?? "system"}</td><td>{l.action}</td><td className="text-xs">{l.targetType} {l.targetId}</td><td className="max-w-xs truncate text-xs text-muted">{l.meta ? JSON.stringify(l.meta) : ""}</td></tr>)}</tbody>
        </table></div>
      </section>
      <section>
        <h2 className="h3 mb-3">Recent emails</h2>
        <div className="card divide-y divide-line text-sm">{emails.map((e) => <details key={e.id} className="px-4 py-2"><summary className="cursor-pointer">{e.to} · {e.subject} · <span className="text-muted">{e.status.toLowerCase()} · {formatDateTime(e.createdAt)}</span></summary><pre className="mt-2 whitespace-pre-wrap text-xs text-muted">{e.body}</pre></details>)}</div>
      </section>
    </div>
  );
}
