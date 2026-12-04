import "server-only";
import { db } from "./db";

export type PriceStats = { n: number; min: number; median: number; max: number } | null;

/**
 * Real marketplace pricing: percentiles of currently listed, priced packages for a format (optionally by emirate).
 * Returns null below MIN_SAMPLE so we never present a "market rate" built from one or two listings.
 * These are asking prices from listings, not transaction prices, and are described that way in the UI.
 */
export const MIN_SAMPLE = 3;

export async function priceStats(kind: string, emirate?: string | null): Promise<PriceStats> {
  const rows = await db.offering.findMany({
    where: { kind, isActive: true, priceFils: { gt: 0 }, priceType: { in: ["FIXED", "FROM"] }, profile: { status: "PUBLISHED", isDemo: false, ...(emirate ? { emirate } : {}) } },
    select: { priceFils: true },
    take: 500,
  });
  return summarize(rows.map((r) => r.priceFils as number));
}

export function summarize(values: number[]): PriceStats {
  if (values.length < MIN_SAMPLE) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return { n: v.length, min: v[0], median: v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2), max: v[v.length - 1] };
}

/** Deterministic negotiation hint from actual data. Never guarantees outcomes and never invents rates. */
export function negotiationHint(priceFils: number, stats: PriceStats, role: "payer" | "payee"): string | null {
  if (!stats || priceFils <= 0) return null;
  const diff = Math.round(((priceFils - stats.median) / stats.median) * 100);
  if (Math.abs(diff) <= 10) return `This is within 10% of the median listed price (${stats.n} listings) — a typical, defensible number.`;
  if (diff > 10) return role === "payer" ? `${diff}% above the median of ${stats.n} listed packages. Consider asking what extra (usage rights, exclusivity, reach) justifies it, or counter closer to the median.` : `${diff}% above the median listed price. Make the added value explicit (audience fit, verified metrics, extra deliverables).`;
  return role === "payee" ? `${Math.abs(diff)}% below the median of ${stats.n} listed packages. You may be underpricing — consider a counter closer to the median.` : `${Math.abs(diff)}% below the median listed price. Check scope and delivery dates are realistic before accepting.`;
}
