// Measures page latency against a large dataset (see scale-seed.mjs). Single-user timing first, then 15 concurrent users.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const autocannon = require("autocannon"); const { chromium } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3108";
const cookieFor = async (email, pw) => { const b = await chromium.launch(); const c = await b.newContext(); const p = await c.newPage(); await p.goto(`${BASE}/login`); await p.fill("#email", email); await p.fill("#password", pw); await Promise.all([p.waitForURL((u) => u.pathname.startsWith("/app")), p.click("button:has-text('Log in')")]); const ck = (await c.cookies()).map((x) => `${x.name}=${x.value}`).join("; "); await b.close(); return ck; };
const brand = await cookieFor("demo.brand1@demo.test", "demo-password-123"), admin = await cookieFor("admin@example.com", "change-me-admin-123");
const T = [
  ["Discover podcasts (anon, 1.2k shows)", "/discover/podcasts"], ["Discover influencers filtered", "/discover/influencers?emirate=Dubai&lang=ar&minReach=20000&sort=engagement"], ["Discover guests search", "/discover/guests?q=real"],
  ["Campaigns list (600 open)", "/campaigns"], ["Public profile", "/p/scale-podcast-10"], ["Sitemap (4k profiles)", "/sitemap.xml"],
  ["Discover (signed in, best-match sort)", "/discover/podcasts?sort=best", brand], ["Brand dashboard + recommendations", "/app", brand], ["Brand deals list (1.5k deals)", "/app/deals?tab=active", brand], ["Brand reports", "/app/reports", brand],
  ["Admin overview (15k deals, 100k events)", "/admin", admin], ["Admin marketplace health", "/admin/liquidity", admin], ["Admin finance", "/admin/finance", admin], ["Admin users", "/admin/users", admin],
];
const rows = [];
for (const [name, path, ck] of T) {
  const h = ck ? { cookie: ck } : {}; const lat = [];
  for (let i = 0; i < 6; i++) { const t = performance.now(); const r = await fetch(BASE + path, { headers: h, redirect: "manual" }); await r.arrayBuffer(); if (i > 0) lat.push(performance.now() - t); if (r.status >= 400) { lat.push(NaN); break; } }
  const solo = Math.round(lat.reduce((a, b) => a + b, 0) / lat.length);
  const r = await autocannon({ url: BASE + path, connections: 15, duration: 6, headers: h, timeout: 30 });
  rows.push({ page: name, "1 user ms": solo, "15 users req/s": Math.round(r.requests.average), "p97.5 ms": r.latency.p97_5, "max ms": r.latency.max, errors: r.non2xx + r.errors + r.timeouts });
}
console.table(rows);
const slow = rows.filter((r) => r["1 user ms"] > 1000 || r["p97.5 ms"] > 3000 || r.errors); console.log(slow.length ? `ATTENTION: ${slow.map((r) => r.page).join("; ")}` : "All pages: < 1 s single-user, p97.5 < 3 s at 15 concurrent users, no errors.");
process.exitCode = slow.length ? 1 : 0;
