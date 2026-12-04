// Mobile + throttled network test via Chrome DevTools Protocol ("Slow 4G": 1.6 Mbps down, 750 kbps up, 150 ms RTT; 4× CPU slowdown).
// Reports FCP, LCP, CLS, transferred bytes and load time. Run against a production build.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:3107";
const profile = process.env.NET === "3g" ? { down: 400 * 1024 / 8, up: 400 * 1024 / 8, rtt: 400 } : { down: 1.6 * 1024 * 1024 / 8, up: 750 * 1024 / 8, rtt: 150 };
const pages = ["/", "/discover/podcasts", "/p/the-gulf-money-show-demo", "/campaigns", "/pricing", "/login"];
const b = await chromium.launch();
const rows = [];
for (const path of pages) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: profile.rtt, downloadThroughput: profile.down, uploadThroughput: profile.up });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await p.addInitScript(() => {
    window.__m = { lcp: 0, cls: 0, fcp: 0 };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__m.lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__m.cls += e.value; }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === "first-contentful-paint") window.__m.fcp = e.startTime; }).observe({ type: "paint", buffered: true });
  });
  let bytes = 0;
  p.on("response", async (r) => { try { bytes += (await r.body()).length; } catch {} });
  const t0 = Date.now();
  await p.goto(BASE + path, { waitUntil: "load" });
  const loadMs = Date.now() - t0;
  await p.waitForTimeout(1500);
  const m = await p.evaluate(() => window.__m);
  rows.push({ page: path, "FCP ms": Math.round(m.fcp), "LCP ms": Math.round(m.lcp), CLS: +m.cls.toFixed(3), "KB (uncompressed)": Math.round(bytes / 1024), "load ms": loadMs });
  await ctx.close();
}
await b.close();
console.log(`Mobile (390×844), 4× CPU slowdown, ${process.env.NET === "3g" ? "Slow 3G" : "Slow 4G"}`);
console.table(rows);
const bad = rows.filter((r) => r["LCP ms"] > 4000 || r.CLS > 0.1);
console.log(bad.length ? `Over budget (LCP > 4 s or CLS > 0.1): ${bad.map((r) => r.page).join(", ")}` : "All pages within budget (LCP ≤ 4 s on Slow 4G, CLS ≤ 0.1).");
process.exitCode = bad.length ? 1 : 0;
