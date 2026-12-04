import "server-only";
import { db } from "./db";
import { accessibleProfiles } from "./access";

export type ReportRow = {
  profileId: string; name: string; type: string; client: string;
  deals: number; completed: number; spendFils: number; earnedFils: number; clicks: number;
  metrics: { key: string; source: string; total: number }[];
};

/** Consolidated performance across every profile the user can act for (agency staff see all client brands and talent). */
export async function buildReport(userId: string, from: Date, to: Date): Promise<ReportRow[]> {
  const profiles = await accessibleProfiles(userId, { write: false });
  const rows: ReportRow[] = [];
  for (const p of profiles) {
    const dealWhere = { OR: [{ initiatorProfileId: p.id }, { recipientProfileId: p.id }], createdAt: { gte: from, lte: to } };
    const [deals, completed, spend, earned, clicks, metrics] = await Promise.all([
      db.deal.count({ where: dealWhere }),
      db.deal.count({ where: { ...dealWhere, status: "COMPLETED" } }),
      db.payment.aggregate({ where: { payerProfileId: p.id, status: { in: ["SUCCEEDED", "PARTIALLY_REFUNDED"] }, createdAt: { gte: from, lte: to } }, _sum: { amountFils: true, refundedFils: true } }),
      db.payout.aggregate({ where: { payeeProfileId: p.id, status: { in: ["ELIGIBLE", "PAID"] }, createdAt: { gte: from, lte: to } }, _sum: { amountFils: true } }),
      db.trackingLink.aggregate({ where: { deal: dealWhere }, _sum: { clicks: true } }),
      db.campaignMetric.groupBy({ by: ["key", "source"], where: { deal: dealWhere }, _sum: { value: true } }),
    ]);
    rows.push({
      profileId: p.id, name: p.displayName, type: p.type, client: p.managedByOrgId ? "Represented talent" : p.organizationId ? "Organization profile" : "Own profile",
      deals, completed, spendFils: (spend._sum.amountFils ?? 0) - (spend._sum.refundedFils ?? 0), earnedFils: earned._sum.amountFils ?? 0, clicks: clicks._sum.clicks ?? 0,
      metrics: metrics.map((m) => ({ key: m.key, source: m.source, total: m._sum.value ?? 0 })),
    });
  }
  return rows.filter((r) => r.deals > 0 || r.spendFils > 0 || r.earnedFils > 0).sort((a, b) => b.spendFils + b.earnedFils - (a.spendFils + a.earnedFils));
}

export const csvCell = (v: string | number) => {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralise spreadsheet formula injection
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function reportToCsv(rows: ReportRow[]) {
  const head = ["Profile", "Type", "Relationship", "Deals", "Completed", "Spend AED (confirmed, net of refunds)", "Earnings AED (net of fees)", "Tracked link clicks", "Reported metrics (source)"];
  const lines = rows.map((r) => [r.name, r.type, r.client, r.deals, r.completed, (r.spendFils / 100).toFixed(2), (r.earnedFils / 100).toFixed(2), r.clicks, r.metrics.map((m) => `${m.key}=${m.total} [${m.source}]`).join("; ")].map(csvCell).join(","));
  return [head.map(csvCell).join(","), ...lines].join("\n");
}

export function parseRange(from?: string, to?: string) {
  const end = to && !Number.isNaN(Date.parse(to)) ? new Date(`${to}T23:59:59Z`) : new Date();
  const start = from && !Number.isNaN(Date.parse(from)) ? new Date(`${from}T00:00:00Z`) : new Date(end.getTime() - 30 * 86400_000);
  return { start, end };
}
