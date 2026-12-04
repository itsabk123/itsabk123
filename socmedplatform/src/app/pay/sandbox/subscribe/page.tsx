import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { sandboxProvider, signSandboxEvent } from "@/lib/payments/sandbox";
import { applyWebhook } from "@/lib/payments/process";
import { randomToken } from "@/lib/crypto";
import { formatAed } from "@/lib/money";

export const metadata = { robots: { index: false } };

async function activate(fd: FormData) {
  "use server";
  const user = await requireUser();
  const planCode = String(fd.get("plan"));
  const status = fd.get("decision") === "fail" ? "PAST_DUE" : "ACTIVE";
  const raw = JSON.stringify({ id: `evt_${randomToken(10)}`, type: "subscription.updated", ref: `sbx_sub_${user.id}`, userId: user.id, planCode, status });
  const outcome = await sandboxProvider.parseWebhook(raw, new Headers({ "x-sandbox-signature": signSandboxEvent(raw) }));
  await applyWebhook("sandbox", outcome, JSON.parse(raw));
  redirect(`/app/billing?${status === "ACTIVE" ? "ok=Sandbox+plan+activated" : "err=Sandbox+payment+failed"}`);
}

export default async function SandboxSubscribe({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  await requireUser();
  const plan = await db.plan.findUnique({ where: { code: sp.plan ?? "" } });
  if (!plan) redirect("/app/billing?err=Plan+not+found");
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <form action={activate} className="card-pad space-y-4">
        <div className="badge-warn">Sandbox checkout — no real money moves</div>
        <h1 className="h2">{plan!.name}</h1>
        <p className="text-sm text-muted">{formatAed(sp.interval === "year" ? plan!.priceYearlyFils : plan!.priceMonthlyFils)} per {sp.interval ?? "month"}</p>
        <input type="hidden" name="plan" value={plan!.code} />
        <div className="flex gap-2"><button name="decision" value="ok" className="btn-primary flex-1">Simulate successful payment</button><button name="decision" value="fail" className="btn-secondary">Simulate failure</button></div>
      </form>
    </div>
  );
}
