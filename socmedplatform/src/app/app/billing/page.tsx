import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { Flash, PageHeader } from "@/components/ui";
import { formatAed } from "@/lib/money";
import { formatDate } from "@/lib/time";
import { openBillingPortal, startSubscription } from "./actions";
import Link from "next/link";

export default async function Billing({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const [plans, subs, features] = await Promise.all([
    db.plan.findMany({ where: { isActive: true, priceMonthlyFils: { gt: 0 } }, orderBy: { sort: "asc" } }),
    db.subscription.findMany({ where: { userId: user.id }, include: { plan: true }, orderBy: { createdAt: "desc" } }),
    getConfig("features"),
  ]);
  const active = subs.find((s) => s.status === "ACTIVE" || s.status === "PAST_DUE");
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Plan & billing" sub="Plans unlock higher limits and advanced tools. The marketplace fee on paid deals is separate." />
      <Flash sp={sp} />
      <section className="card-pad space-y-2 text-sm">
        <h2 className="h3">Current plan</h2>
        {active ? <p>{active.plan.name} · <span className={active.status === "ACTIVE" ? "badge-ok" : "badge-bad"}>{active.status.replace("_", " ").toLowerCase()}</span>{active.currentPeriodEnd ? ` · renews ${formatDate(active.currentPeriodEnd)}` : ""}</p> : <p className="text-muted">Free plan.</p>}
        {user.stripeCustomerId && <form action={openBillingPortal}><button className="btn-secondary btn-sm">Manage payment method / cancel</button></form>}
      </section>
      <section className="space-y-3">
        <h2 className="h3">Available plans</h2>
        {!features.subscriptionsCheckout && <p className="rounded-xl bg-paper-deep p-3 text-sm text-muted">Self-serve upgrades are not open yet. <Link href="/contact?topic=general" className="link">Contact us</Link> and we'll activate a plan for you.</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {plans.map((p) => (
            <form key={p.id} action={startSubscription} className="card-pad space-y-2">
              <input type="hidden" name="planCode" value={p.code} />
              <div className="h3">{p.name}</div><p className="text-sm text-muted">{p.tagline}</p>
              <ul className="text-sm">{p.features.map((f) => <li key={f}>— {f}</li>)}</ul>
              <div className="flex gap-2 pt-2">
                <button name="interval" value="month" className="btn-primary btn-sm" disabled={!features.subscriptionsCheckout}>{formatAed(p.priceMonthlyFils)} / month</button>
                {p.priceYearlyFils > 0 && <button name="interval" value="year" className="btn-secondary btn-sm" disabled={!features.subscriptionsCheckout}>{formatAed(p.priceYearlyFils)} / year</button>}
              </div>
            </form>
          ))}
        </div>
      </section>
    </div>
  );
}
