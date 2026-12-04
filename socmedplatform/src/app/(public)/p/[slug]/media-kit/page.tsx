import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getActingContext } from "@/lib/access";
import { SourceTag } from "@/components/ui";
import { formatAed, formatNumber } from "@/lib/money";
import { OFFERING_KINDS, GUEST_APPEARANCE_TYPES, languageLabel, platformLabel } from "@/lib/taxonomy";
import { formatDate } from "@/lib/time";
import { PrintButton } from "@/components/print-button";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Media kit", robots: { index: false } };

export default async function MediaKit({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await db.profile.findUnique({
    where: { slug },
    include: { podcast: true, guest: true, influencer: true, socialAccounts: true, metrics: true, audience: true, offerings: { where: { isActive: true } }, reviewsReceived: { where: { state: "PUBLISHED" }, select: { rating: true } } },
  });
  const ctx = await getActingContext();
  const mine = !!ctx?.profiles.some((x) => x.id === p?.id);
  if (!p || !["PODCAST", "INFLUENCER", "GUEST"].includes(p.type) || (p.status !== "PUBLISHED" && !mine) || (p.visibility === "PRIVATE" && !mine)) notFound();
  const ratings = p.reviewsReceived.map((r) => r.rating);
  const avg = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;
  const geo = p.audience.filter((a) => a.dimension === "GEO").sort((a, b) => b.share - a.share).slice(0, 5);
  const age = p.audience.filter((a) => a.dimension === "AGE").sort((a, b) => b.share - a.share);
  return (
    <div className="mx-auto max-w-3xl bg-white px-4 py-8 sm:px-6 sm:py-10 print:max-w-none print:px-0 print:py-0">
      <div className="mb-6 flex items-center justify-between print:hidden"><Link href={`/p/${p.slug}`} className="link text-sm">← Back to profile</Link><PrintButton /></div>
      <header className="border-b-2 border-ink pb-5">
        <div className="text-xs uppercase tracking-widest text-gold">Media kit · {p.type === "PODCAST" ? "Podcast" : p.type === "GUEST" ? "Guest" : "Creator"}</div>
        <h1 className="mt-1 font-serif text-4xl text-ink">{p.displayName}</h1>
        {p.headline && <p className="mt-2 text-lg text-charcoal">{p.headline}</p>}
        <p className="mt-2 text-sm text-muted">{[p.city, p.emirate].filter(Boolean).join(", ")}{p.languages.length ? ` · ${p.languages.map(languageLabel).join(", ")}` : ""}{p.verifiedAt ? " · Verified profile" : ""}</p>
      </header>
      {p.bio && <section className="mt-6"><h2 className="font-serif text-xl text-ink">About</h2><p className="mt-1 whitespace-pre-line text-sm leading-6">{p.bio}</p></section>}
      {p.guest && (
        <section className="mt-6"><h2 className="font-serif text-xl text-ink">Expertise</h2>
          <p className="mt-1 text-sm">{[p.guest.professionalTitle, p.guest.company].filter(Boolean).join(", ")}</p>
          {p.guest.topics.length > 0 && <p className="mt-1 text-sm"><b>Topics:</b> {p.guest.topics.join(", ")}</p>}
          <p className="mt-1 text-sm"><b>Open to:</b> {p.guest.appearanceTypes.map((t) => GUEST_APPEARANCE_TYPES[t] ?? t).join(", ")}</p>
        </section>
      )}
      {(p.socialAccounts.length > 0 || p.metrics.length > 0) && (
        <section className="mt-6"><h2 className="font-serif text-xl text-ink">Audience</h2>
          <div className="overflow-x-auto"><table className="mt-2 w-full text-left text-sm"><thead><tr className="border-b border-line text-xs uppercase text-muted"><th className="py-1">Channel / metric</th><th>Value</th><th>Engagement</th><th>Source</th></tr></thead>
            <tbody>
              {p.socialAccounts.map((s) => <tr key={s.id} className="border-b border-line"><td className="py-1.5">{platformLabel[s.platform] ?? s.platform} @{s.handle}</td><td>{formatNumber(s.followers)}</td><td>{s.engagementRate !== null ? `${s.engagementRate}%` : "—"}</td><td><SourceTag source={s.source} /></td></tr>)}
              {p.metrics.map((m) => <tr key={m.id} className="border-b border-line"><td className="py-1.5">{m.key.replaceAll("_", " ")}</td><td>{formatNumber(m.value)}</td><td>—</td><td><SourceTag source={m.source} /></td></tr>)}
            </tbody></table></div>
          {geo.length > 0 && <p className="mt-3 text-sm"><b>Where:</b> {geo.map((g) => `${g.bucket} ${g.share}%`).join(" · ")}</p>}
          {age.length > 0 && <p className="mt-1 text-sm"><b>Age:</b> {age.map((g) => `${g.bucket} ${g.share}%`).join(" · ")}</p>}
        </section>
      )}
      {p.offerings.length > 0 && (
        <section className="mt-6"><h2 className="font-serif text-xl text-ink">Packages & rates</h2>
          <div className="overflow-x-auto"><table className="mt-2 w-full text-left text-sm"><tbody>
            {p.offerings.map((o) => <tr key={o.id} className="border-b border-line"><td className="py-1.5"><b>{o.title}</b><div className="text-xs text-muted">{OFFERING_KINDS[o.kind]?.label}{o.deliveryDays ? ` · ${o.deliveryDays} days` : ""}</div></td><td className="text-end">{o.priceType === "FREE" ? "Free" : o.priceType === "ON_REQUEST" ? "On request" : `${o.priceType === "FROM" ? "from " : ""}${formatAed(o.priceFils)}`}</td></tr>)}
          </tbody></table></div>
        </section>
      )}
      {avg && <p className="mt-6 text-sm">Rated {avg.toFixed(1)}/5 across {ratings.length} completed collaboration(s) on {SITE.name}.</p>}
      <footer className="mt-10 border-t border-line pt-3 text-xs text-muted">
        <p>Profile: {SITE.url}/p/{p.slug}{p.showContact && p.contactEmail ? ` · ${p.contactEmail}` : ""}</p>
        <p>Figures marked "Self-reported" have not been independently verified. Generated {formatDate(new Date())}.</p>
      </footer>
    </div>
  );
}
