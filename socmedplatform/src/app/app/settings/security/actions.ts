"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser, verifyPassword } from "@/lib/auth";
import { decryptField, encryptField, sha256 } from "@/lib/crypto";
import { backupCodes, generateSecret, verifyTotp } from "@/lib/totp";
import { audit } from "@/lib/audit";
import { str } from "@/lib/forms";
import { rateLimit } from "@/lib/rate-limit";
import { cookies } from "next/headers";
import { signValue } from "@/lib/crypto";

const P = "/app/settings/security";

export async function beginTotp() {
  const user = await requireUser();
  if (user.totpEnabledAt) redirect(P);
  await db.user.update({ where: { id: user.id }, data: { totpSecret: encryptField(generateSecret()) } });
  redirect(P);
}

export async function confirmTotp(fd: FormData) {
  const user = await requireUser();
  if (!user.totpSecret || user.totpEnabledAt) redirect(P);
  if (!(await rateLimit(`totp-setup:${user.id}`, 10, 900))) redirect(`${P}?err=Too+many+attempts`);
  if (!verifyTotp(decryptField(user.totpSecret), str(fd, "code", 10))) redirect(`${P}?err=That+code+didn%27t+match.+Check+your+phone%27s+clock+and+try+again.`);
  const codes = backupCodes();
  await db.user.update({ where: { id: user.id }, data: { totpEnabledAt: new Date(), totpBackupHashes: codes.map((c) => sha256(c.replace("-", ""))) } });
  await audit(user.id, "auth.2fa_enabled", { type: "User", id: user.id });
  // Show the backup codes exactly once, via a short-lived signed cookie.
  (await cookies()).set("mj_codes", signValue({ codes }, 120), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/app/settings/security", maxAge: 120 });
  redirect(`${P}?ok=Two-step+login+is+on`);
}

export async function disableTotp(fd: FormData) {
  const user = await requireUser();
  if (!user.totpEnabledAt || !user.totpSecret) redirect(P);
  if (!(await verifyPassword(String(fd.get("password") ?? ""), user.passwordHash))) redirect(`${P}?err=Password+is+incorrect`);
  if (!verifyTotp(decryptField(user.totpSecret), str(fd, "code", 10))) redirect(`${P}?err=Code+is+incorrect`);
  await db.user.update({ where: { id: user.id }, data: { totpSecret: null, totpEnabledAt: null, totpBackupHashes: [] } });
  await audit(user.id, "auth.2fa_disabled", { type: "User", id: user.id });
  redirect(`${P}?ok=Two-step+login+turned+off`);
}
