// Correctness at scale: discovery counts, paging and sort order must match the database exactly. Uses a DB seeded by scale-seed.mjs.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { PrismaClient } = require("@prisma/client"); const db = new PrismaClient();
const BASE = process.env.BASE_URL ?? "http://localhost:3108";
const text = async (p) => (await (await fetch(BASE + p)).text()).replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
let fail = 0; const ck = (n, c, d = "") => { console.log(c ? "PASS" : "FAIL", n, c ? "" : d); if (!c) fail++; };
for (const [path, type] of [["podcasts", "PODCAST"], ["influencers", "INFLUENCER"], ["guests", "GUEST"], ["brands", "BRAND"]]) {
  const total = await db.profile.count({ where: { type, status: "PUBLISHED", visibility: { not: "PRIVATE" } } });
  const t = await text(`/discover/${path}?sort=newest`);
  const shown = Number(t.match(/(\d+) results?/)?.[1]); const pages = Number(t.match(/Page \d+ of (\d+)/)?.[1] ?? 1);
  ck(`${path}: result count equals database (${total})`, shown === total, `shown ${shown}`);
  ck(`${path}: page count covers every profile (${Math.ceil(total / 24)} pages)`, pages === Math.ceil(total / 24), `pages ${pages}`);
}
const lastPage = Math.ceil(1203 / 24); const tl = await text(`/discover/podcasts?sort=newest&page=${lastPage}`); ck("last page of podcasts is reachable and non-empty", /Page \d+ of/.test(tl) && /Podcast|podcast/.test(tl));
const top = await db.profile.findFirst({ where: { type: "PODCAST", status: "PUBLISHED" }, orderBy: [{ reachMax: { sort: "desc", nulls: "last" } }, { lastActiveAt: "desc" }] });
ck("sort=reach: first result is the highest-reach podcast across ALL podcasts", (await text("/discover/podcasts?sort=reach")).includes(top.displayName.slice(0, 20)), top.displayName);
const topEr = await db.profile.findFirst({ where: { type: "INFLUENCER", status: "PUBLISHED" }, orderBy: [{ engagementAvg: { sort: "desc", nulls: "last" } }, { lastActiveAt: "desc" }] });
ck("sort=engagement: first result is the highest-engagement creator across ALL influencers", (await text("/discover/influencers?sort=engagement")).includes(topEr.displayName.slice(0, 20)), topEr.displayName);
const a = await text("/discover/podcasts?sort=reach&page=1"), b = await text("/discover/podcasts?sort=reach&page=2");
const names = (t) => new Set([...t.matchAll(/(?:Gulf|Desert|Marina|Palm|Creek|Skyline) (?:Voice|Studio|Media|Insights|Talks|Collective) \d+/g)].map((m) => m[0]));
const A = names(a), B = names(b); ck("paging: pages 1 and 2 are disjoint and full (24 each)", A.size === 24 && B.size === 24 && ![...A].some((x) => B.has(x)), `${A.size}/${B.size}`);
const f = await text("/discover/podcasts?emirate=Dubai&sort=reach"); const dubai = await db.profile.count({ where: { type: "PODCAST", status: "PUBLISHED", OR: [{ emirate: "Dubai" }, { serviceAreas: { has: "Dubai" } }] } });
ck(`filter: Dubai count equals database (${dubai})`, Number(f.match(/(\d+) results?/)?.[1]) === dubai);
const best = await text("/discover/podcasts"); ck("relevance view reports the true total and tells the user only the best 400 are ranked", Number(best.match(/(\d+) results?/)?.[1]) === 1203 && /best matches out of 1203/.test(best), best.match(/Showing[^.]*\./)?.[0] ?? "no cap notice");
await db.$disconnect(); process.exitCode = fail ? 1 : 0;
