import "server-only";

/**
 * WhatsApp Cloud API (Meta). Business-initiated messages must use a pre-approved TEMPLATE, and are sent only to users who
 * explicitly opted in (User.whatsappOptIn) with a verified phone number. Configure:
 *   WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_TEMPLATE (approved template with ONE body variable), WHATSAPP_LANG (default en)
 */
export const whatsappEnabled = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_TEMPLATE);

export function normalisePhone(raw: string | null | undefined) {
  const d = (raw ?? "").replace(/[^\d+]/g, "");
  if (/^\+\d{8,15}$/.test(d)) return d.slice(1);
  if (/^00\d{8,15}$/.test(d)) return d.slice(2);
  if (/^05\d{8}$/.test(d)) return `971${d.slice(1)}`; // UAE mobile written locally
  return null;
}

export async function sendWhatsApp(phone: string, text: string): Promise<{ ok: boolean; error?: string }> {
  if (!whatsappEnabled()) return { ok: false, error: "not configured" };
  const to = normalisePhone(phone);
  if (!to) return { ok: false, error: "invalid phone" };
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp", to, type: "template",
        template: { name: process.env.WHATSAPP_TEMPLATE, language: { code: process.env.WHATSAPP_LANG ?? "en" }, components: [{ type: "body", parameters: [{ type: "text", text: text.slice(0, 900) }] }] },
      }),
    });
    return res.ok ? { ok: true } : { ok: false, error: `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, error: String(e).slice(0, 200) };
  }
}
