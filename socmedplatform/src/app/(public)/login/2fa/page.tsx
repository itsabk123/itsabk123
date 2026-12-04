import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { verifyLogin2fa } from "@/app/auth-actions";
import { Flash } from "@/components/ui";
import { readSigned } from "@/lib/crypto";

export const metadata = { title: "Two-step verification", robots: { index: false } };

export default async function TwoFactor({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  if (!readSigned((await cookies()).get("mj_2fa")?.value)) redirect("/login");
  return (
    <div className="page max-w-md py-14">
      <h1 className="h2">Two-step verification</h1>
      <p className="mt-2 text-muted">Enter the 6-digit code from your authenticator app, or one of your backup codes.</p>
      <div className="mt-6"><Flash sp={sp} /></div>
      <form action={verifyLogin2fa} className="card-pad space-y-4">
        <input type="hidden" name="next" value={sp.next ?? ""} />
        <div><label className="label" htmlFor="code">Code</label><input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" autoFocus required className="input text-center text-lg tracking-widest" /></div>
        <button className="btn-primary w-full">Verify</button>
      </form>
    </div>
  );
}
