import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

/**
 * Transports, first configured wins:
 *  1. SMTP  (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE=1 for port 465) — works with any hosting mailbox, Brevo, SES SMTP, Mailgun…
 *  2. Resend (RESEND_API_KEY)
 *  3. none → messages stay "LOGGED" in the outbox (viewable in Admin → Audit & system)
 */
export type MailTransport = "smtp" | "resend" | "none";
export const mailTransport = (): MailTransport => (process.env.SMTP_HOST ? "smtp" : process.env.RESEND_API_KEY ? "resend" : "none");

let _t: Transporter | null = null;
const smtp = () =>
  (_t ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "1" || Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  }));

export async function deliver(to: string, subject: string, text: string): Promise<{ ok: boolean; error?: string }> {
  const from = process.env.EMAIL_FROM ?? "Majlis <no-reply@example.com>";
  try {
    if (mailTransport() === "smtp") {
      await smtp().sendMail({ from, to, subject, text });
      return { ok: true };
    }
    if (mailTransport() === "resend") {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to, subject, text }),
      });
      return res.ok ? { ok: true } : { ok: false, error: `HTTP ${res.status}` };
    }
    return { ok: false, error: "no transport" };
  } catch (e) {
    return { ok: false, error: String(e).slice(0, 300) };
  }
}
