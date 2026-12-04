// Concurrency test. Run against a PRODUCTION build (`npm run build && npm start`), never `next dev`.
//   node tests/perf/load.mjs            (BASE_URL default http://localhost:3107, CONNECTIONS default 25, SECONDS default 8)
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const autocannon = require("autocannon");
const BASE = process.env.BASE_URL ?? "http://localhost:3107";
const c = Number(process.env.CONNECTIONS ?? 25), d = Number(process.env.SECONDS ?? 8);

// Sign in once with a browser to obtain a real session cookie for authenticated pages.
let cookie = "";
try {
  const { chromium } = require("playwright");
  const b = await chromium.launch(); const ctx = await b.newContext(); const p = await ctx.newPage();
  await p.goto(`${BASE}/login`); await p.fill("#email", "demo.brand1@demo.test"); await p.fill("#password", "demo-password-123");
  await Promise.all([p.waitForURL(/\/app/), p.click("button:has-text('Log in')")]);
  cookie = (await ctx.cookies()).map((x) => `${x.name}=${x.value}`).join("; ");
  await b.close();
} catch (e) { console.log("(skipping authenticated pages:", e.message.split("\n")[0], ")"); }

const targets = [
  ["Home", "/"], ["Discover podcasts", "/discover/podcasts"], ["Discover (filtered)", "/discover/influencers?emirate=Dubai&lang=en&minReach=5000"],
  ["Public profile", "/p/the-gulf-money-show-demo"], ["Campaigns", "/campaigns"], ["Pricing", "/pricing"],
  ...(cookie ? [["Dashboard (signed in)", "/app", cookie], ["Deals (signed in)", "/app/deals", cookie]] : []),
];
const rows = [];
for (const [name, path, ck] of targets) {
  const r = await autocannon({ url: BASE + path, connections: c, duration: d, headers: ck ? { cookie: ck } : {}, timeout: 20 });
  const bad = r.non2xx + r.errors + r.timeouts;
  rows.push({ page: name, "req/s": Math.round(r.requests.average), "p50 ms": r.latency.p50, "p97.5 ms": r.latency.p97_5, "p99 ms": r.latency.p99, "max ms": r.latency.max, errors: bad });
}
console.table(rows);
const worst = Math.max(...rows.map((r) => r["p97.5 ms"]));
const errs = rows.reduce((a, r) => a + r.errors, 0);
console.log(`${c} concurrent connections × ${d}s each. Worst p97.5 latency: ${worst} ms. Failed requests: ${errs}.`);
process.exitCode = errs > 0 ? 1 : 0;
