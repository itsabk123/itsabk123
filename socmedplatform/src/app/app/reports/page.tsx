import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { buildReport, parseRange } from "@/lib/reports";
import { PageHeader, SourceTag } from "@/components/ui";
import { formatAed, formatNumber } from "@/lib/money";
import { formatDate } from "@/lib/time";
import { PrintButton } from "@/components/print-button";

export default async function Reports({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const { start, end } = parseRange(sp.from, sp.to);
  const [rows, orgs] = await Promise.all([buildReport(user.id, start, end), db.organizationMember.findMany({ where: { userId: user.id, role: { in: ["OWNER", "ADMIN", "MANAGER"] } }, include: { organization: true } })]);
  const brandName = sp.brand?.slice(0, 80) || orgs.find((o) => o.organization.type === "AGENCY")?.organization.name || user.name;
  const tot = rows.reduce((a, r) => ({ deals: a.deals + r.deals, completed: a.completed + r.completed, spend: a.spend + r.spendFils, earned: a.earned + r.earnedFils, clicks: a.clicks + r.clicks }), { deals: 0, completed: 0, spend: 0, earned: 0, clicks: 0 });
  return (
    <div className="max-w-5xl">
      <div className="print:hidden">
        <PageHeader title="Reports" sub="Consolidated results across every profile you manage — client brands, represented talent and your own. White-label: set the name shown on the printed report." actions={<><a href={`/api/reports/csv?from=${start.toISOString().slice(0, 10)}&to=${end.toISOString().slice(0, 10)}`} className="btn-secondary">Download CSV</a><PrintButton /></>} />
        <form className="card-pad mb-6 flex flex-wrap items-end gap-3">
          <div><label className="label text-xs" htmlFor="from">From</label><input id="from" name="from" type="date" defaultValue={start.toISOString().slice(0, 10)} className="input" /></div>
          <div><label className="label text-xs" htmlFor="to">To</label><input id="to" name="to" type="date" defaultValue={end.toISOString().slice(0, 10)} className="input" /></div>
          <div className="min-w-[14rem] flex-1"><label className="label text-xs" htmlFor="brand">Report header name</label><input id="brand" name="brand" defaultValue={sp.brand ?? brandName} className="input" /></div>
          <button className="btn-primary">Update</button>
        </form>
      </div>
      <div className="card-pad print:border-0 print:p-0">
        <div className="border-b-2 border-ink pb-3"><div className="text-xs uppercase tracking-widest text-gold">Performance report</div><h1 className="font-serif text-3xl text-ink">{brandName}</h1><p className="text-sm text-muted">{formatDate(start)} – {formatDate(end)} · UAE time</p></div>
        <div className="my-5 grid gap-3 sm:grid-cols-4 text-sm">
          <div><div className="stat-label">Deals</div><div className="stat-value">{tot.deals}</div><div className="text-xs text-muted">{tot.completed} completed</div></div>
          <div><div className="stat-label">Spend (confirmed)</div><div className="stat-value">{formatAed(tot.spend)}</div></div>
          <div><div className="stat-label">Earnings (net)</div><div className="stat-value">{formatAed(tot.earned)}</div></div>
          <div><div className="stat-label">Tracked clicks</div><div className="stat-value">{formatNumber(tot.clicks)}</div></div>
        </div>
        {rows.length ? rows.map((r) => (
          <div key={r.profileId} className="border-t border-line py-4 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><span className="font-medium text-ink">{r.name} <span className="text-xs text-muted">· {r.type.toLowerCase()} · {r.client}</span></span><span>{r.deals} deals · {r.completed} completed · spend {formatAed(r.spendFils)} · earned {formatAed(r.earnedFils)} · {formatNumber(r.clicks)} clicks</span></div>
            {r.metrics.length > 0 && <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-muted">{r.metrics.map((m) => <li key={m.key + m.source}>{m.key.replaceAll("_", " ")}: {formatNumber(m.total)} <SourceTag source={m.source} /></li>)}</ul>}
          </div>
        )) : <p className="py-6 text-sm text-muted">No activity in this period.</p>}
        <p className="mt-4 text-xs text-muted">Figures from different sources are shown separately and never combined. Click counts are platform-measured; other results are as reported by the parties.</p>
      </div>
    </div>
  );
}
