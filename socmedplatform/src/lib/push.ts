import "server-only";
import webpush from "web-push";
import { db } from "./db";

/** Web Push (VAPID). Generate keys once: `npx web-push generate-vapid-keys`, then set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY. */
export const pushEnabled = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

export async function sendPush(userId: string, payload: { title: string; body?: string; link?: string }) {
  if (!pushEnabled()) return;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? `mailto:${process.env.EMAIL_FROM?.match(/<(.+)>/)?.[1] ?? "admin@example.com"}`, process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  const subs = await db.pushSubscription.findMany({ where: { userId } });
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 });
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => {}); // expired
      }
    }),
  );
}

/** Only genuine browser push services may be registered: the server will POST to this URL, so arbitrary hosts would be an SSRF vector. */
const PUSH_HOSTS = [/(^|\.)fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)android\.googleapis\.com$/];
export const isPushEndpoint = (e: string) => { try { const u = new URL(e); return u.protocol === "https:" && !u.port && PUSH_HOSTS.some((r) => r.test(u.hostname)); } catch { return false; } };

