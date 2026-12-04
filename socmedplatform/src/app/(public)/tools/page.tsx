import Link from "next/link";
import { formatAed, formatNumber } from "@/lib/money";
import { priceStats } from "@/lib/market";
import { OFFERING_KINDS } from "@/lib/taxonomy";
import { one, type SP } from "@/lib/discovery";

export const metadata = { title: "Free calculators: podcast ad rates, campaign reach, ROI", description: "Free calculators for UAE podcast hosts, brands and creators: sponsorship rate, campaign reach from budget, and cost per lead / acquisition / ROAS.", alternates: { canonical: "/tools" } };

const num = (sp: SP, k: string) => {
  const n = Number(one(sp, k).replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export default async function Tools({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const downloads = num(sp, "dl"), cpm = num(sp, "cpm"), slots = num(sp, "slots") ?? 1, eps = num(sp, "eps");
  const perSlot = downloads && cpm ? (downloads / 1000) * cpm : null;
  const budget = num(sp, "budget"), cpm2 = num(sp, "cpm2");
  const imps = budget && cpm2 ? (budget / cpm2) * 1000 : null;
  const spend = num(sp, "spend"), leads = num(sp, "leads"), conv = num(sp, "conv"), rev = num(sp, "rev");
  const ranges = await Promise.all(["MID_ROLL", "HOST_READ", "SPONSORED_EPISODE"].map(async (k) => [k, await priceStats(k)] as const));
  const Field = ({ n, label, ph, v }: { n: string; label: string; ph?: string; v?: string }) => (
    <div><label className="label text-xs" htmlFor={n}>{label}</label><input id={n} name={n} defaultValue={v ?? one(sp, n)} inputMode="decimal" className="input" placeholder={ph} /></div>
  );
  return (
    <div className="page max-w-4xl py-12">
      <div className="eyebrow mb-3">Free tools</div>
      <h1 className="h1 !text-4xl">Calculators for hosts, brands and creators</h1>
      <p className="lead mt-4">These calculators use only the numbers you enter — we don't assume rates or results. Use them to sanity-check a quote, then <Link href="/discover/podcasts" className="link">find partners</Link>.</p>

      <section className="card-pad mt-10 space-y-4" id="rate">
        <h2 className="h2 !text-xl">Podcast sponsorship rate</h2>
        <p className="text-sm text-muted">Price per ad slot = (downloads per episode ÷ 1,000) × CPM. Enter the CPM you've been quoted or want to test.</p>
        <form method="get" action="/tools#rate" className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Field n="dl" label="Downloads / listens per episode" ph="e.g. 5000" /><Field n="cpm" label="CPM (AED per 1,000)" ph="your assumption" /><Field n="slots" label="Ad slots per episode" ph="1" /><Field n="eps" label="Episodes in the deal" ph="e.g. 4" />
          <div className="sm:col-span-4"><button className="btn-primary">Calculate</button></div>
        </form>
        {perSlot !== null && (
          <div className="rounded-xl bg-paper p-4 text-sm"><div className="font-serif text-2xl text-ink">{formatAed(Math.round(perSlot * 100))} per slot</div>
            <p className="mt-1 text-muted">{slots} slot(s) per episode → {formatAed(Math.round(perSlot * slots * 100))}{eps ? ` · ${eps} episodes → ${formatAed(Math.round(perSlot * slots * eps * 100))}` : ""}</p></div>
        )}
        {ranges.some(([, r]) => r) && (
          <div className="text-sm"><div className="stat-label mb-1">For reference: asking prices listed on this marketplace</div>
            <ul className="text-muted">{ranges.filter(([, r]) => r).map(([k, r]) => <li key={k}>{OFFERING_KINDS[k].label}: median {formatAed(r!.median)} (range {formatAed(r!.min)}–{formatAed(r!.max)}, {r!.n} listings)</li>)}</ul></div>
        )}
      </section>

      <section className="card-pad mt-6 space-y-4" id="reach">
        <h2 className="h2 !text-xl">Campaign reach from budget</h2>
        <p className="text-sm text-muted">Estimated impressions = (budget ÷ CPM) × 1,000. It's an estimate from your CPM assumption — not a promise of delivery.</p>
        <form method="get" action="/tools#reach" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field n="budget" label="Budget (AED)" ph="e.g. 20000" /><Field n="cpm2" label="Expected CPM (AED)" ph="your assumption" />
          <div className="self-end"><button className="btn-primary">Estimate</button></div>
        </form>
        {imps !== null && <div className="rounded-xl bg-paper p-4"><div className="font-serif text-2xl text-ink">≈ {formatNumber(Math.round(imps))} impressions</div></div>}
      </section>

      <section className="card-pad mt-6 space-y-4" id="roi">
        <h2 className="h2 !text-xl">Cost per lead, acquisition & ROAS</h2>
        <p className="text-sm text-muted">Enter what a campaign cost and what you recorded. Attribution depends on how you tracked results (coupon codes, tracked links, surveys).</p>
        <form method="get" action="/tools#roi" className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Field n="spend" label="Spend (AED)" /><Field n="leads" label="Leads" /><Field n="conv" label="Customers / conversions" /><Field n="rev" label="Revenue attributed (AED)" />
          <div className="sm:col-span-4"><button className="btn-primary">Calculate</button></div>
        </form>
        {spend !== null && (leads || conv || rev) && (
          <div className="grid grid-cols-1 gap-3 rounded-xl bg-paper p-4 text-sm sm:grid-cols-3">
            {leads && <div><div className="stat-label">Cost per lead</div><div className="font-serif text-xl text-ink">{formatAed(Math.round((spend / leads) * 100))}</div></div>}
            {conv && <div><div className="stat-label">Cost per acquisition</div><div className="font-serif text-xl text-ink">{formatAed(Math.round((spend / conv) * 100))}</div></div>}
            {rev && <div><div className="stat-label">Return on ad spend</div><div className="font-serif text-xl text-ink">{(rev / spend).toFixed(2)}×</div></div>}
          </div>
        )}
      </section>
    </div>
  );
}
