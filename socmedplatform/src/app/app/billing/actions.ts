"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { paymentProvider } from "@/lib/payments";
import { audit } from "@/lib/audit";
import { str } from "@/lib/forms";
import { safeMessage } from "@/lib/errors";

export async function startSubscription(fd: FormData) {
  const user = await requireUser();
  const features = await getConfig("features");
  if (!features.subscriptionsCheckout) redirect("/app/billing?err=Self-serve+plans+are+not+open+yet.+Contact+us+to+upgrade.");
  const plan = await db.plan.findUnique({ where: { code: str(fd, "planCode") } });
  const interval = str(fd, "interval") === "year" ? "year" : "month";
  if (!plan || !plan.isActive || plan.priceMonthlyFils <= 0) redirect("/app/billing?err=Plan+not+available");
  if (!user.emailVerifiedAt) redirect("/app/billing?err=Confirm+your+email+first");
  const provider = paymentProvider();
  if (!provider.createSubscriptionCheckout) redirect("/app/billing?err=Subscriptions+aren%27t+supported+by+the+payment+provider");
  const base = process.env.APP_URL ?? "http://localhost:3107";
  try {
    const r = await provider.createSubscriptionCheckout!({
      userId: user.id, planCode: plan.code, planName: plan.name, interval, customerId: user.stripeCustomerId, customerEmail: user.email,
      priceId: interval === "year" ? plan.stripePriceYearly : plan.stripePriceMonthly, amountFils: interval === "year" ? plan.priceYearlyFils : plan.priceMonthlyFils,
      successUrl: `${base}/app/billing?ok=Thanks+%E2%80%94+your+plan+activates+once+the+payment+provider+confirms`, cancelUrl: `${base}/app/billing?err=Checkout+cancelled`,
    });
    if (r.customerId && r.customerId !== user.stripeCustomerId) await db.user.update({ where: { id: user.id }, data: { stripeCustomerId: r.customerId } });
    await audit(user.id, "subscription.checkout", { type: "Plan", id: plan.code });
    redirect(r.url);
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw e;
    redirect(`/app/billing?err=${encodeURIComponent(safeMessage(e))}`);
  }
}

export async function openBillingPortal() {
  const user = await requireUser();
  const provider = paymentProvider();
  if (!user.stripeCustomerId || !provider.createBillingPortal) redirect("/app/billing?err=No+billing+account+yet");
  const r = await provider.createBillingPortal!(user.stripeCustomerId!, `${process.env.APP_URL ?? "http://localhost:3107"}/app/billing`);
  redirect(r.url);
}
