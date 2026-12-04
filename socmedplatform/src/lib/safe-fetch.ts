import "server-only";
import dns from "dns";
import dnsp from "dns/promises";
import net from "net";
import { Agent } from "undici";

/** True for loopback, private, link-local, CGNAT, multicast, unspecified and IPv6 unique-local addresses. */
export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === "::" || v === "::1") return true;
    if (v.startsWith("::ffff:")) return isPrivateIp(v.slice(7)); // IPv4-mapped
    return /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || v.startsWith("ff");
  }
  return true;
}

/**
 * Connection-time guard. The address is validated inside the same DNS lookup the socket then uses, so a hostile DNS server
 * cannot answer "public" to a pre-check and "private" to the real connection (DNS rebinding).
 */
export const guardedAgent = new Agent({
  connect: {
    lookup(hostname: string, options: { all?: boolean }, cb: (err: Error | null, address: string | dns.LookupAddress[], family?: number) => void) {
      dnsp.lookup(hostname, { all: true }).then(
        (addrs) => {
          if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) return cb(new Error("blocked address"), "");
          if (options?.all) return cb(null, addrs);
          cb(null, addrs[0].address, addrs[0].family);
        },
        (e) => cb(e, ""),
      );
    },
  },
});

/**
 * Fetches a user-supplied URL safely: http(s) only, standard ports, every hop's DNS result checked against private ranges,
 * manual redirects (max 3), 8 s timeout and a 256 KB body cap. Used for website ownership checks.
 */
export async function safeFetchText(rawUrl: string, maxBytes = 256 * 1024): Promise<{ status: number; text: string } | null> {
  let url = new URL(rawUrl);
  for (let hop = 0; hop < 4; hop++) {
    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (url.port && !["80", "443"].includes(url.port)) return null;
    if (url.username || url.password) return null;
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addrs = net.isIP(host) ? [{ address: host }] : await dnsp.lookup(host, { all: true }).catch(() => []);
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(url, { redirect: "manual", signal: ctrl.signal, headers: { "User-Agent": "MajlisVerifier/1.0", Accept: "text/html,text/plain" }, dispatcher: guardedAgent } as RequestInit);
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        url = new URL(res.headers.get("location")!, url);
        continue;
      }
      const reader = res.body?.getReader();
      let got = 0;
      const chunks: Uint8Array[] = [];
      while (reader) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        got += value.length;
        chunks.push(value);
        if (got >= maxBytes) { await reader.cancel(); break; }
      }
      return { status: res.status, text: Buffer.concat(chunks).toString("utf8") };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}
