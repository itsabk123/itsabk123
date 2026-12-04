import QRCode from "qrcode";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { decryptField, readSigned } from "@/lib/crypto";
import { otpauthUri } from "@/lib/totp";
import { Flash, PageHeader } from "@/components/ui";
import { SITE } from "@/lib/site";
import { beginTotp, confirmTotp, disableTotp } from "./actions";

export default async function Security({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const codes = readSigned<{ codes: string[] }>((await cookies()).get("mj_codes")?.value)?.codes;
  const pending = !user.totpEnabledAt && user.totpSecret ? decryptField(user.totpSecret) : null;
  const qr = pending ? await QRCode.toDataURL(otpauthUri(pending, user.email, SITE.name), { margin: 1, width: 200 }) : null;
  return (
    <div className="max-w-xl space-y-6">
      <PageHeader title="Two-step login" sub="Protects your account with a code from an authenticator app (Google Authenticator, 1Password, Authy…). Strongly recommended for admins and anyone handling payments." />
      <Flash sp={sp} />
      {codes && (
        <div className="card-pad space-y-2 border-gold/40 bg-gold-soft/40">
          <h2 className="h3">Save your backup codes</h2>
          <p className="text-sm text-muted">Each code works once if you lose your phone. They won't be shown again.</p>
          <pre className="rounded-xl bg-white p-3 text-sm">{codes.join("\n")}</pre>
        </div>
      )}
      {user.totpEnabledAt ? (
        <form action={disableTotp} className="card-pad space-y-3">
          <p className="text-sm">Two-step login is <span className="badge-ok">on</span>. To turn it off, confirm your password and a current code.</p>
          <input name="password" type="password" className="input" placeholder="Password" required />
          <input name="code" inputMode="numeric" className="input" placeholder="6-digit code" required />
          <button className="btn-danger btn-sm">Turn off</button>
        </form>
      ) : pending ? (
        <form action={confirmTotp} className="card-pad space-y-3">
          <p className="text-sm">1. Scan this QR code in your authenticator app (or type the key). 2. Enter the 6-digit code it shows.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr && <img src={qr} alt="QR code for your authenticator app" width={200} height={200} className="rounded-xl border border-line" />}
          <code className="block break-all rounded-lg bg-paper p-2 text-xs">{pending}</code>
          <input name="code" inputMode="numeric" className="input" placeholder="6-digit code" required autoFocus />
          <button className="btn-primary">Turn on</button>
        </form>
      ) : (
        <form action={beginTotp} className="card-pad"><button className="btn-primary">Set up two-step login</button></form>
      )}
    </div>
  );
}
