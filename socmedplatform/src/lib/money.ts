/** All money is stored as integer fils (1 AED = 100 fils). */
export const toFils = (aed: number) => Math.round(aed * 100);
export const toAed = (fils: number) => fils / 100;

export function formatAed(fils: number | null | undefined, opts: { compact?: boolean } = {}) {
  if (fils === null || fils === undefined) return "—";
  const aed = fils / 100;
  return new Intl.NumberFormat("en-AE", {
    style: "currency",
    currency: "AED",
    maximumFractionDigits: opts.compact || Number.isInteger(aed) ? 0 : 2,
    notation: opts.compact && aed >= 10000 ? "compact" : "standard",
  }).format(aed);
}

export function formatNumber(n: number | null | undefined) {
  if (n === null || n === undefined) return "—";
  return new Intl.NumberFormat("en", { notation: n >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n);
}

export function parseAedToFils(v: FormDataEntryValue | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/[, ]/g, "").trim();
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return null;
  return toFils(n);
}

/** Largest amount accepted in any money field (AED 10 million) — keeps values far below the database integer limit. */
export const MAX_AED = 10_000_000;

/**
 * Strict money parsing for user input. Empty is allowed (null). Anything non-numeric, negative, with more than 2 decimals
 * or above MAX_AED is an error — never silently treated as zero.
 */
export function parseAedStrict(v: FormDataEntryValue | null | undefined): { fils: number | null; error: string | null } {
  const raw = v === null || v === undefined ? "" : String(v).replace(/[, ]/g, "").trim();
  if (!raw) return { fils: null, error: null };
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return { fils: null, error: "Enter an amount in AED using numbers only (for example 2500 or 2500.50)." };
  const n = Number(raw);
  if (n > MAX_AED) return { fils: null, error: `Amounts can't exceed AED ${MAX_AED.toLocaleString("en")}. Contact us for larger engagements.` };
  return { fils: toFils(n), error: null };
}
