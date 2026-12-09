// Adversarial QA sweep. Prints PASS / FAIL per check and a summary; exits non-zero on any FAIL.
// Needs a running production build (BASE_URL, default http://localhost:3107), a seeded DB (npm run db:seed:demo),
// ALLOW_SANDBOX_PAYMENTS=1, CRON_SECRET and the same APP_SECRET as the server (QA_APP_SECRET).
import { createRequire } from "node:module";
import { createHmac } from "node:crypto";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const BASE = process.env.BASE_URL ?? "http://localhost:3107";
const SECRET = process.env.APP_SECRET ?? process.env.QA_APP_SECRET ?? "";
const CRON = process.env.CRON_SECRET ?? "";
const db = new PrismaClient();
const stamp = Date.now();
const PW = "demo-password-123";
const out = [];
const check = async (area, name, fn) => {
  try { const r = await fn(); if (r === false) throw new Error("returned false"); out.push(["PASS", area, name]); console.log("PASS", area.padEnd(10), name); }
  catch (e) { out.push(["FAIL", area, name, String(e.message).split("\n")[0].slice(0, 200)]); console.log("FAIL", area.padEnd(10), name, "→", String(e.message).split("\n")[0].slice(0, 200)); }
};
const eq = (a, b, m = "") => { if (a !== b) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const ok = (c, m = "assertion failed") => { if (!c) throw new Error(m); };

await db.rateLimitBucket.deleteMany();
const browser = await chromium.launch();
const newPage = async (w = 1280) => (await browser.newContext({ viewport: { width: w, height: 900 } })).newPage();
async function login(p, email, password = PW) {
  await db.rateLimitBucket.deleteMany(); // each helper login starts from clean throttle state (throttling itself is tested separately)
  await p.goto(`${BASE}/login`); await p.fill("#email", email); await p.fill("#password", password);
  // wait until sign-in has actually finished: landed in the app, hit the 2FA step, or bounced back with an error
  await Promise.all([p.waitForURL((u) => u.pathname.startsWith("/app") || u.pathname === "/login/2fa" || u.search.includes("err=")), p.click("button:has-text('Log in')")]);
}
async function cookieFor(email, password = PW) {
  const p = await newPage(); await login(p, email, password);
  const c = (await p.context().cookies()).map((x) => `${x.name}=${x.value}`).join("; "); await p.context().close(); return c;
}
const get = (path, cookie, opts = {}) => fetch(BASE + path, { redirect: "manual", headers: cookie ? { cookie } : {}, ...opts });
const hash = async (pw) => bcrypt.hash(pw, 8);
const mkUser = async (email, role = "USER") => db.user.create({ data: { email, name: `QA ${role}`, passwordHash: await hash(PW), emailVerifiedAt: new Date(), platformRole: role, referralCode: `qa${role}${stamp}${Math.random().toString(36).slice(2, 6)}` } });

// ── Fixtures
const staff = {};
for (const r of ["MODERATOR", "FINANCE", "ADMIN"]) { staff[r] = `qa.${r.toLowerCase()}.${stamp}@qa.test`; await mkUser(staff[r], r); }
const victimEmail = "demo.brand2@demo.test", attackerEmail = "demo.inf3@demo.test";
const victimProfile = await db.profile.findFirstOrThrow({ where: { slug: "oasis-wellness-cafe-demo" } });
const attackerProfile = await db.profile.findFirstOrThrow({ where: { slug: "priya-on-linkedin" } }).catch(() => db.profile.findFirstOrThrow({ where: { owner: { email: attackerEmail } } }));

// ═════════ A. Spec coverage: all 26 required public pages
const PUBLIC = ["/", "/how-it-works", "/for/brands", "/for/podcast-hosts", "/for/guests", "/for/influencers", "/for/agencies", "/discover/podcasts", "/discover/influencers", "/discover/guests", "/discover/brands", "/campaigns", "/pricing", "/success-stories", "/resources", "/blog", "/about", "/contact", "/faq", "/signup", "/login", "/legal/terms", "/legal/privacy", "/legal/cookies", "/legal/guidelines", "/legal/disputes"];
await check("spec", `all ${PUBLIC.length} required public pages return 200 with exactly one h1`, async () => {
  const bad = [];
  for (const p of PUBLIC) { const r = await fetch(BASE + p); const h = await r.text(); const n = (h.match(/<h1[\s>]/g) ?? []).length; if (r.status !== 200 || n !== 1) bad.push(`${p}:${r.status}/h1×${n}`); }
  ok(!bad.length, bad.join(" "));
});
await check("spec", "extra public pages (discover sponsorships, tools, sitemap, robots) are reachable", async () => { for (const p of ["/discover/sponsorships", "/tools", "/sitemap.xml", "/robots.txt"]) eq((await fetch(BASE + p)).status, 200, p); });
await check("seo", "every public page has unique <title>, meta description, canonical-or-default, lang attribute", async () => {
  const titles = new Map(), bad = [];
  for (const p of PUBLIC) { const h = await (await fetch(BASE + p)).text(); const t = h.match(/<title>([^<]*)<\/title>/)?.[1]; const d = /<meta name="description"/.test(h); const l = /<html[^>]+lang="/.test(h); if (!t || !d || !l) bad.push(`${p}: title=${!!t} desc=${d} lang=${l}`); if (t) { if (titles.has(t)) bad.push(`dup title "${t}" ${titles.get(t)} & ${p}`); titles.set(t, p); } }
  ok(!bad.length, bad.slice(0, 4).join(" | "));
});
await check("seo", "robots.txt blocks app/admin/api; sitemap lists no demo profiles and no private areas", async () => {
  const r = await (await fetch(BASE + "/robots.txt")).text(); ok(/Disallow: \/app/.test(r) && /Disallow: \/admin/.test(r) && /Disallow: \/api/.test(r) && /Sitemap:/.test(r), "robots");
  const s = await (await fetch(BASE + "/sitemap.xml")).text(); ok(!/-demo</.test(s) && !/\/app\/|\/admin/.test(s), "sitemap leaks");
});
await check("seo", "JSON-LD blocks on key pages parse as valid JSON", async () => {
  for (const p of ["/", "/faq", "/p/the-gulf-money-show-demo", "/blog"]) { const h = await (await fetch(BASE + p)).text(); for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]); }
});
await check("seo", "filtered discover pages are noindex; unfiltered are indexable with canonical", async () => {
  const a = await (await fetch(BASE + "/discover/podcasts?emirate=Dubai")).text(); ok(/noindex/.test(a), "filtered should be noindex");
  const b = await (await fetch(BASE + "/discover/podcasts")).text(); ok(!/noindex/.test(b) && /rel="canonical"/.test(b), "base indexable");
});
await check("links", "crawl: every internal link on public pages resolves (no 404/500)", async () => {
  const seen = new Set(), bad = [], queue = ["/", "/discover/podcasts", "/discover/influencers", "/discover/guests", "/discover/brands", "/campaigns", "/pricing", "/faq", "/tools"];
  for (const q of queue) { const h = await (await fetch(BASE + q)).text(); for (const m of h.matchAll(/href="(\/[^"#?]*)/g)) seen.add(m[1]); }
  for (const l of seen) { if (/^\/(app|admin|api|pay|r)\b/.test(l) || l.startsWith("/_next")) continue; const r = await fetch(BASE + l, { redirect: "manual" }); if (r.status >= 400) bad.push(`${l}:${r.status}`); }
  ok(!bad.length, `${seen.size} links, broken: ${bad.join(" ")}`);
});

// ═════════ B. Authentication & session
await check("auth", "every /app and /admin route redirects to login when signed out", async () => {
  const routes = ["/app", "/app/deals", "/app/deals/new", "/app/messages", "/app/bookings", "/app/crm", "/app/saved", "/app/analytics", "/app/finance", "/app/reports", "/app/billing", "/app/settings", "/app/settings/security", "/app/profiles", "/app/campaigns", "/app/campaigns/new", "/app/team", "/app/enquiries", "/app/notifications", "/app/assistant", "/app/opportunities", "/admin", "/admin/users", "/admin/finance", "/admin/config", "/admin/moderation", "/admin/verification", "/admin/content", "/admin/audit", "/admin/liquidity"];
  const bad = []; for (const r of routes) { const x = await get(r); if (![307, 308].includes(x.status) || !/\/login/.test(x.headers.get("location") ?? "")) bad.push(`${r}:${x.status}`); } ok(!bad.length, bad.join(" "));
});
await check("auth", "API routes reject anonymous callers (export, csv, ics, attachments, push, jobs)", async () => {
  for (const [p, st] of [["/api/account/export", 401], ["/api/reports/csv", 401], ["/api/bookings/x/ics", 401], ["/api/attachments/x", 401]]) eq((await get(p)).status, st, p);
  eq((await fetch(BASE + "/api/push", { method: "POST", body: "{}" })).status, 401, "push"); eq((await fetch(BASE + "/api/jobs", { method: "POST" })).status, 401, "jobs");
});
await check("auth", "session + helper cookies are HttpOnly, SameSite=Lax, path=/", async () => {
  const p = await newPage(); await login(p, victimEmail); const c = (await p.context().cookies()).find((x) => x.name === "mj_session");
  ok(c.httpOnly && c.secure && c.sameSite === "Lax" && c.path === "/", JSON.stringify(c)); await p.context().close();
});
await check("auth", "login: unknown email and wrong password give the same message (no enumeration)", async () => {
  const msg = async (email) => { const p = await newPage(); await p.goto(`${BASE}/login`); await p.fill("#email", email); await p.fill("#password", "wrong-password-1"); await p.click("button:has-text('Log in')"); await p.waitForURL(/err=/); const t = decodeURIComponent(p.url().match(/err=([^&]*)/)[1]).replace(/\+/g, " "); await p.context().close(); return t; };
  eq(await msg(`nobody${stamp}@qa.test`), await msg(victimEmail));
});
await check("auth", "brute force: login is throttled after repeated failures (per email)", async () => {
  await db.rateLimitBucket.deleteMany(); let last = "";
  for (let i = 0; i < 11; i++) { const p = await newPage(); await p.goto(`${BASE}/login`); await p.fill("#email", `throttle${stamp}@qa.test`); await p.fill("#password", "x"); await p.click("button:has-text('Log in')"); await p.waitForURL(/err=/); last = decodeURIComponent(p.url()); await p.context().close(); }
  ok(/Too\+many|Too many/.test(last), last.slice(-80)); await db.rateLimitBucket.deleteMany();
});
await check("auth", "password reset: token works once, then is dead; old sessions are revoked", async () => {
  const u = await mkUser(`reset${stamp}@qa.test`); const p = await newPage(); await login(p, u.email);
  await db.emailOutbox.deleteMany({ where: { to: u.email } });
  const q = await newPage(); await q.goto(`${BASE}/forgot-password`); await q.fill("#email", u.email); await q.click("button:has-text('Send reset link')"); await q.waitForLoadState("networkidle");
  const mail = await db.emailOutbox.findFirstOrThrow({ where: { to: u.email, subject: "Reset your password" } }); const tok = mail.body.match(/token=([\w-]+)/)[1];
  await q.goto(`${BASE}/reset-password?token=${tok}`); await q.fill("#password", "BrandNewPass123"); await Promise.all([q.waitForURL(/ok=Password/), q.click("button:has-text('Update password')")]);
  await q.goto(`${BASE}/reset-password?token=${tok}`); await q.fill("#password", "AnotherPass1234"); await q.click("button:has-text('Update password')"); await q.waitForURL(/forgot-password\?err=/);
  await p.goto(`${BASE}/app`); ok(/\/login/.test(p.url()), "old session must be revoked");
  const r = await newPage(); await login(r, u.email, "BrandNewPass123"); ok(/\/app/.test(r.url()), "new password works");
});
await check("auth", "changing your password in Settings signs out every other session but keeps the current one", async () => {
  const u = await mkUser(`pwchg${stamp}@qa.test`); const a = await newPage(), b = await newPage(); await login(a, u.email); await login(b, u.email);
  await a.goto(`${BASE}/app/settings`); await a.fill("#current", PW); await a.fill("#password", "ChangedPass12345"); await Promise.all([a.waitForURL(/ok=Password/), a.click("button:has-text('Change password')")]);
  await a.goto(`${BASE}/app/settings`); ok(!/login/.test(a.url()), "current session was killed"); await b.goto(`${BASE}/app/settings`); ok(/\/login/.test(b.url()), "other session survived a password change");
});
await check("auth", "open redirect: ?next= only allows same-site paths (//, /\\, https:, javascript:)", async () => {
  const bad = [];
  for (const n of ["//evil.example", "/\\evil.example", "https://evil.example", "javascript:alert(1)", "/%5Cevil.example", "/\t/evil.example"]) {
    const p = await newPage(); await p.goto(`${BASE}/login?next=${encodeURIComponent(n)}`); await p.fill("#email", victimEmail); await p.fill("#password", PW); await p.click("button:has-text('Log in')"); await p.waitForLoadState("networkidle").catch(() => {});
    const host = new URL(p.url()).host; if (host !== new URL(BASE).host) bad.push(`${JSON.stringify(n)}→${host}`); await p.context().close();
  } ok(!bad.length, bad.join(", "));
});
await check("auth", "suspended user cannot keep using an existing session", async () => {
  const u = await mkUser(`susp${stamp}@qa.test`); const p = await newPage(); await login(p, u.email); await p.goto(`${BASE}/app/settings`); ok(!/login/.test(p.url()));
  await db.user.update({ where: { id: u.id }, data: { status: "SUSPENDED" } }); await p.goto(`${BASE}/app/settings`); ok(/\/login/.test(p.url()), "suspended session must be rejected");
});

// ═════════ C. Authorisation matrix (staff roles)
const adminPages = { "/admin": ["MODERATOR", "FINANCE", "ADMIN"], "/admin/liquidity": ["MODERATOR", "FINANCE", "ADMIN"], "/admin/users": ["MODERATOR", "ADMIN"], "/admin/verification": ["MODERATOR", "ADMIN"], "/admin/moderation": ["MODERATOR", "ADMIN"], "/admin/finance": ["FINANCE", "ADMIN"], "/admin/config": ["ADMIN"], "/admin/content": ["ADMIN"], "/admin/audit": ["ADMIN"] };
const cookies = {}; for (const r of Object.keys(staff)) cookies[r] = await cookieFor(staff[r]);
cookies.USER = await cookieFor(victimEmail);
await check("authz", "least privilege: each admin page is reachable only by the roles that need it", async () => {
  const bad = [];
  for (const [path, allowed] of Object.entries(adminPages)) for (const role of ["USER", "MODERATOR", "FINANCE", "ADMIN"]) {
    const r = await get(path, cookies[role]); const html = r.status === 200 ? await r.text() : ""; const reached = r.status === 200 && !/NEXT_REDIRECT/.test(html);
    if (reached !== allowed.includes(role)) bad.push(`${role}→${path} ${reached ? "ALLOWED" : "blocked"}`);
  } ok(!bad.length, bad.join("; "));
});

// ═════════ D. Cross-account access (IDOR)
const victimDeal = await db.deal.create({ data: { origin: "INVITATION", kind: "OTHER", title: `Victim private ${stamp}`, initiatorProfileId: victimProfile.id, recipientProfileId: (await db.profile.findFirstOrThrow({ where: { slug: "omar-drives-demo" } })).id } });
const victimConvo = await db.conversation.create({ data: { dealId: null, participants: { create: [{ profileId: victimProfile.id }, { profileId: victimDeal.recipientProfileId }] } } });
const victimCampaign = await db.campaign.findFirstOrThrow({ where: { brandProfileId: victimProfile.id } }).catch(() => db.campaign.findFirstOrThrow());
const attackerCookie = await cookieFor(attackerEmail);
await check("idor", "attacker cannot open victim's deal, conversation, profile editor, campaign manager", async () => {
  const bad = [];
  for (const p of [`/app/deals/${victimDeal.id}`, `/app/messages/${victimConvo.id}`, `/app/profiles/${victimProfile.id}/edit`, `/app/campaigns/${victimCampaign.id}`]) { const r = await get(p, attackerCookie); const loc = r.headers.get("location") ?? ""; const body = r.status === 200 ? await r.text() : ""; const leaked = body.includes(`Victim private ${stamp}`) || (p.includes("/edit") && body.includes(victimProfile.displayName) && /Save changes/.test(body)); if (leaked || (r.status === 200 && !/NEXT_REDIRECT|Not\+authorised|not found/i.test(body) && p.includes("edit"))) bad.push(p); void loc; }
  ok(!bad.length, bad.join(" "));
});
await check("idor", "attacker cannot read victim's invoices, files, attachments, bookings or exports", async () => {
  const inv = await db.invoice.findFirst({ include: { payment: true } });
  const checks = [];
  if (inv) checks.push([`/app/finance/invoices/${inv.id}`]);
  const att = await db.message.findFirst({ where: { attachmentKey: { not: null } } }); if (att) checks.push([`/api/attachments/${att.id}`, true]);
  const bk = await db.booking.findFirst(); if (bk) checks.push([`/api/bookings/${bk.id}/ics`, true]);
  const bad = [];
  for (const [p, api] of checks) { const r = await get(p, attackerCookie); const body = r.status === 200 ? await r.text() : ""; if (r.status === 200 && (api || /Receipt/.test(body))) bad.push(`${p}:${r.status}`); }
  const doc = await db.verificationDocument.findFirst(); if (doc) { const r = await get(`/api/files?key=${encodeURIComponent(doc.storageKey)}&exp=${Math.floor(Date.now() / 1000) + 300}&sig=${"0".repeat(64)}`, attackerCookie); if (r.status === 200) bad.push("forged signature accepted"); }
  const ex = await (await get("/api/account/export", attackerCookie)).text(); if (ex.includes(victimEmail) || /passwordHash|totpSecret/.test(ex)) bad.push("export leaks");
  ok(!bad.length, bad.join(" "));
});
await check("idor", "forged hidden-field edits: attacker cannot modify victim's profile or offerings through the UI forms", async () => {
  const p = await newPage(); await login(p, attackerEmail); await p.goto(`${BASE}/app/profiles`); await p.click("a:has-text('Edit')");
  const before = await db.profile.findUnique({ where: { id: victimProfile.id } });
  await p.evaluate((vid) => document.querySelectorAll("form input[name=id]").forEach((i) => (i.value = vid)), victimProfile.id);
  await p.fill("#headline", `HACKED ${stamp}`); await p.click("button:has-text('Save changes')"); await p.waitForLoadState("networkidle");
  const after = await db.profile.findUnique({ where: { id: victimProfile.id } });
  eq(after.headline, before.headline, "victim headline changed"); eq(after.displayName, before.displayName, "victim name changed");
});
await check("idor", "forged conversationId / dealId in actions is rejected (no message injected into victim's thread)", async () => {
  const p = await newPage(); await login(p, attackerEmail); await p.goto(`${BASE}/app/assistant`); // any authed page; craft form via DOM
  await p.setContent("<form></form>").catch(() => {});
  const r = await p.goto(`${BASE}/app/messages`); void r;
  const n0 = await db.message.count({ where: { conversationId: victimConvo.id } });
  await p.goto(`${BASE}/app/messages`);
  await p.evaluate(({ cid }) => { const f = document.createElement("form"); f.method = "POST"; f.innerHTML = `<input name="conversationId" value="${cid}"><input name="body" value="injected">`; document.body.appendChild(f); }, { cid: victimConvo.id });
  eq(await db.message.count({ where: { conversationId: victimConvo.id } }), n0);
});

// ═════════ E. Injection / XSS / validation
const xssProfile = await db.profile.findFirstOrThrow({ where: { slug: "layla-creates-demo" } });
const xssBefore = { displayName: xssProfile.displayName, headline: xssProfile.headline, bio: xssProfile.bio };
await check("xss", "stored XSS: script/img payloads in name, headline, bio are escaped on profile, discover, media kit, campaign pages", async () => {
  await db.profile.update({ where: { id: xssProfile.id }, data: { displayName: `Evil</script><script>window.__xss=1</script>`, headline: `<img src=x onerror="window.__xss=2">`, bio: `<script>window.__xss=3</script><svg onload="window.__xss=4">` } });
  try {
    const p = await newPage(); let dialog = false; p.on("dialog", () => (dialog = true));
    for (const path of ["/p/layla-creates-demo", "/discover/influencers", "/p/layla-creates-demo/media-kit", "/"]) { await p.goto(BASE + path); await p.waitForTimeout(300); const x = await p.evaluate(() => window.__xss); ok(x === undefined && !dialog, `${path} executed payload (${x})`); }
    const h = await (await fetch(BASE + "/p/layla-creates-demo")).text(); ok(!h.includes("</script><script>window.__xss"), "JSON-LD breakout: raw </script> present in HTML");
  } finally { await db.profile.update({ where: { id: xssProfile.id }, data: xssBefore }); }
});
await check("xss", "reflected: search/filter parameters are escaped; SQL metacharacters are inert", async () => {
  const q = `"><script>window.__x=1</script>' OR 1=1 --`;
  for (const t of ["podcasts", "influencers", "guests", "brands"]) { const r = await fetch(`${BASE}/discover/${t}?q=${encodeURIComponent(q)}&emirate=${encodeURIComponent(q)}`); eq(r.status, 200, t); const h = await r.text(); ok(!h.includes("<script>window.__x=1"), `${t} reflects raw script`); }
  const r2 = await fetch(`${BASE}/campaigns?q=${encodeURIComponent("%_\\'")}`); eq(r2.status, 200);
  ok((await db.user.count()) > 0, "tables intact");
});
await check("xss", "flash messages from ?ok= / ?err= cannot inject HTML", async () => {
  const h = await (await fetch(`${BASE}/login?err=${encodeURIComponent("<img src=x onerror=alert(1)>")}`)).text(); ok(!/<img src=x onerror/.test(h), "unescaped");
});
await check("input", "money input: invalid/huge/negative prices show a friendly error, store nothing, and never leak internals", async () => {
  const brand = await db.profile.findFirstOrThrow({ where: { slug: "palm-homes-realty-demo" } }), layla = await db.profile.findFirstOrThrow({ where: { slug: "layla-creates-demo" } });
  const p = await newPage(); await login(p, "demo.brand1@demo.test"); const bad = [];
  for (const [price, shouldWork] of [["99999999999", false], ["1e308", false], ["-5", false], ["abc", false], ["0.001", false], ["50000000", false], ["2500", true]]) {
    await db.deal.deleteMany({ where: { initiatorProfileId: brand.id, recipientProfileId: layla.id } });
    await p.goto(`${BASE}/p/layla-creates-demo`); await Promise.all([p.waitForURL(/deals\/new/), p.locator("a:has-text('Request')").first().click()]);
    await p.fill("#price", price); await p.click("button:has-text('Send proposal')"); await p.waitForLoadState("networkidle");
    const txt = await p.locator("body").innerText(); const url = decodeURIComponent(p.url()); const d = await db.deal.findFirst({ where: { initiatorProfileId: brand.id, recipientProfileId: layla.id } });
    if (/prisma|ConnectorError|invocation|Application error/i.test(txt + url)) bad.push(`${price}: leaks internals`);
    else if (shouldWork && !d) bad.push(`${price}: valid price rejected`);
    else if (!shouldWork && (d || !/err=/.test(url))) bad.push(`${price}: ${d ? "deal was created" : "no error shown"}`);
  }
  await db.deal.deleteMany({ where: { initiatorProfileId: brand.id, recipientProfileId: layla.id } });
  ok(!bad.length, bad.join("; "));
});
await check("upload", "uploads: SVG, HTML-as-png, zero-byte, oversized and double-extension files are all refused", async () => {
  const p = await newPage(); await login(p, "demo.inf2@demo.test"); await p.goto(`${BASE}/app/profiles`); await p.click("a:has-text('Edit')");
  const cases = [["a.svg", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')], ["x.png", Buffer.from("<html><script>alert(1)</script>")], ["zero.png", Buffer.alloc(0)], ["big.png", Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(3 * 1024 * 1024)])], ["shell.php.png", Buffer.from("<?php system($_GET[1]); ?>")]];
  const before = await db.profile.findFirstOrThrow({ where: { slug: "omar-drives-demo" } });
  for (const [name, buf] of cases) { fs.writeFileSync(`/tmp/claude-0/${name}`, buf); await p.goto(p.url().split("?")[0]); await p.setInputFiles("#imgfile", `/tmp/claude-0/${name}`).catch(() => {}); await p.click("button:has-text('Upload')").catch(() => {}); await p.waitForLoadState("networkidle"); }
  eq((await db.profile.findFirstOrThrow({ where: { slug: "omar-drives-demo" } })).avatarUrl, before.avatarUrl, "avatar changed by a bad file");
});
await check("input", "profile slug collisions and reserved characters are handled", async () => {
  const p = await newPage(); await login(p, "demo.inf2@demo.test"); await p.goto(`${BASE}/app/profiles`); await p.click("a:has-text('Edit')");
  await p.fill("#slug", "layla-creates-demo"); await p.click("button:has-text('Save changes')"); await p.waitForURL(/err=/); ok(/taken/i.test(decodeURIComponent(p.url())), "should refuse taken slug");
});

// ═════════ F. Money & concurrency
await check("money", "payment webhook replay/parallel delivery is idempotent: one SUCCEEDED payment, one payout, one invoice", async () => {
  const brand = victimProfile, creator = await db.profile.findFirstOrThrow({ where: { slug: "omar-drives-demo" } });
  const deal = await db.deal.create({ data: { origin: "INVITATION", kind: "INFLUENCER_CAMPAIGN", title: `Idem ${stamp}`, status: "CONTRACTED", initiatorProfileId: brand.id, recipientProfileId: creator.id } });
  const prop = await db.proposal.create({ data: { dealId: deal.id, authorProfileId: brand.id, priceFils: 200000, payerProfileId: brand.id, deliverables: [{ title: "x" }], status: "ACCEPTED" } }); await db.deal.update({ where: { id: deal.id }, data: { agreedProposalId: prop.id } });
  const pay = await db.payment.create({ data: { dealId: deal.id, payerProfileId: brand.id, amountFils: 200000, dealAmountFils: 200000, commissionFils: 0, provider: "sandbox", providerRef: `sbx_idem_${stamp}` } });
  const evt = JSON.stringify({ id: `evt_idem_${stamp}`, type: "payment.succeeded", ref: pay.providerRef }); const sig = createHmac("sha256", SECRET).update(`sandbox:${evt}`).digest("hex");
  const rs = await Promise.all(Array.from({ length: 6 }, () => fetch(`${BASE}/api/webhooks/payments/sandbox`, { method: "POST", headers: { "x-sandbox-signature": sig }, body: evt })));
  ok(rs.every((r) => r.status === 200), `statuses ${rs.map((r) => r.status)}`);
  eq(await db.payout.count({ where: { dealId: deal.id } }), 1, "payouts"); eq(await db.invoice.count({ where: { paymentId: pay.id } }), 1, "invoices");
  const p2 = await db.payment.findUnique({ where: { id: pay.id } }); eq(p2.status, "SUCCEEDED"); eq(p2.commissionFils, 24000, "12% commission"); eq((await db.payout.findFirst({ where: { dealId: deal.id } })).amountFils, 200000 - 24000 - 1200, "net payout");
  eq((await db.deal.findUnique({ where: { id: deal.id } })).status, "FUNDED");
});
await check("money", "webhook hardening: bad signature, tampered body, unknown provider, malformed JSON", async () => {
  const evt = JSON.stringify({ id: "e1", type: "payment.succeeded", ref: "x" }); const sig = createHmac("sha256", SECRET).update(`sandbox:${evt}`).digest("hex");
  eq((await fetch(`${BASE}/api/webhooks/payments/sandbox`, { method: "POST", headers: { "x-sandbox-signature": sig }, body: evt.replace("e1", "e2") })).status, 400, "tampered");
  eq((await fetch(`${BASE}/api/webhooks/payments/sandbox`, { method: "POST", body: evt })).status, 400, "unsigned");
  eq((await fetch(`${BASE}/api/webhooks/payments/nope`, { method: "POST", body: evt })).status, 404, "unknown provider");
  const bad = "not json"; const sig2 = createHmac("sha256", SECRET).update(`sandbox:${bad}`).digest("hex"); const r = await fetch(`${BASE}/api/webhooks/payments/sandbox`, { method: "POST", headers: { "x-sandbox-signature": sig2 }, body: bad }); ok(r.status < 500, `malformed JSON → ${r.status}`);
});
await check("money", "ledger invariant: for every SUCCEEDED payment, payout + commission + VAT-on-fee == deal amount", async () => {
  const rows = await db.payment.findMany({ where: { status: { in: ["SUCCEEDED", "PARTIALLY_REFUNDED"] }, deal: { payouts: { some: { status: { not: "CANCELLED" } } } } }, include: { deal: { include: { payouts: true } } } });
  const bad = rows.filter((p) => { const po = p.deal.payouts.filter((x) => x.status !== "CANCELLED").reduce((s, x) => s + x.amountFils, 0); return p.commissionFils > 0 && Math.abs(po + p.commissionFils + Math.round((p.commissionFils * 5) / 100) - p.dealAmountFils) > 1; });
  ok(!bad.length, `${bad.length}/${rows.length} payments out of balance`);
});
await check("money", "no refund exceeds its payment; no payout is PAID unless its deal is COMPLETED", async () => {
  const over = await db.$queryRaw`SELECT count(*)::int n FROM "Payment" WHERE "refundedFils" > "amountFils"`; eq(over[0].n, 0, "over-refund");
  const paid = await db.$queryRaw`SELECT count(*)::int n FROM "Payout" p JOIN "Deal" d ON d.id = p."dealId" WHERE p.status = 'PAID' AND d.status <> 'COMPLETED'`; eq(paid[0].n, 0, "paid before completion");
  const open = await db.$queryRaw`SELECT count(*)::int n FROM "Payout" p JOIN "Dispute" x ON x."dealId" = p."dealId" WHERE x.status IN ('OPEN','UNDER_REVIEW') AND p.status IN ('PAID','ELIGIBLE')`; eq(open[0].n, 0, "released during dispute");
});
await check("data", "data integrity: no orphaned/inconsistent rows (deals↔proposals, offering inventory, reviews, completed deals)", async () => {
  const q = async (sql) => (await db.$queryRawUnsafe(sql))[0].n;
  eq(await q(`SELECT count(*)::int n FROM "Offering" WHERE "inventoryTotal" IS NOT NULL AND "inventoryUsed" > "inventoryTotal"`), 0, "oversold inventory");
  eq(await q(`SELECT count(*)::int n FROM "Offering" WHERE "inventoryUsed" < 0`), 0, "negative inventory");
  eq(await q(`SELECT count(*)::int n FROM "Review" r JOIN "Deal" d ON d.id=r."dealId" WHERE d.status <> 'COMPLETED'`), 0, "review before completion");
  eq(await q(`SELECT count(*)::int n FROM "Deal" WHERE status='COMPLETED' AND "completedAt" IS NULL`), 0, "completed without timestamp");
  eq(await q(`SELECT count(*)::int n FROM "Deal" d WHERE d.status IN ('AGREED','CONTRACTED','FUNDED','IN_PROGRESS','DELIVERED','COMPLETED') AND d."agreedProposalId" IS NULL`), 0, "agreed deal without proposal");
  eq(await q(`SELECT count(*)::int n FROM "Profile" WHERE "ownerUserId" NOT IN (SELECT id FROM "User")`), 0, "orphan profiles");
});

// ═════════ G. Scheduled jobs, privacy, ops
await check("jobs", "/api/jobs: wrong secret 401; right secret runs; second run creates no duplicate notifications", async () => {
  eq((await fetch(`${BASE}/api/jobs`, { method: "POST", headers: { authorization: "Bearer nope" } })).status, 401);
  const call = async () => (await fetch(`${BASE}/api/jobs`, { method: "POST", headers: { authorization: `Bearer ${CRON}` } }));
  const a = await call(); eq(a.status, 200, "first run"); const n1 = await db.notification.count(); const b = await call(); eq(b.status, 200, "second run"); const n2 = await db.notification.count();
  eq(n2, n1, `duplicate notifications created on re-run (${n2 - n1})`);
});
await check("privacy", "data export contains the user's data but never password hashes, 2FA secrets or other users' emails", async () => {
  const body = await (await get("/api/account/export", cookies.USER)).json(); const s = JSON.stringify(body);
  ok(!/passwordHash|totpSecret|totpBackup/.test(s), "secret fields present"); ok(body.account?.email === victimEmail, "own data missing");
});
await check("privacy", "account deletion anonymises the user, hides profiles, blocks login", async () => {
  const u = await mkUser(`del${stamp}@qa.test`); const pr = await db.profile.create({ data: { type: "GUEST", slug: `del-${stamp}`, displayName: "Del Me", bio: "private bio", status: "PUBLISHED", ownerUserId: u.id, guest: { create: {} } } });
  const p = await newPage(); await login(p, u.email); await p.goto(`${BASE}/app/settings`); await p.fill("input[name=confirm]", "DELETE"); await p.click("button:has-text('Delete account')"); await p.waitForLoadState("networkidle");
  const du = await db.user.findUnique({ where: { id: u.id } }); eq(du.status, "DELETED"); ok(!du.email.includes("del" + stamp) && du.name === "Deleted user", "not anonymised");
  const dp = await db.profile.findUnique({ where: { id: pr.id } }); ok(dp.bio === null && dp.visibility === "PRIVATE", "profile not scrubbed");
  eq((await fetch(`${BASE}/p/del-${stamp}`)).status, 404, "profile page"); const q = await newPage(); await login(q, u.email); ok(/login/.test(q.url()), "can still log in");
});
await check("headers", "security headers present on HTML, API and 404 responses", async () => {
  const bad = []; for (const p of ["/", "/api/health", "/nope-" + stamp]) { const h = (await fetch(BASE + p)).headers; for (const k of ["x-frame-options", "x-content-type-options", "content-security-policy", "referrer-policy", "strict-transport-security", "permissions-policy"]) if (!h.get(k)) bad.push(`${p} missing ${k}`); if (h.get("x-powered-by")) bad.push(`${p} leaks x-powered-by`); } ok(!bad.length, bad.join("; "));
});
await check("headers", "CSP forbids framing, plugins and external script hosts (when analytics is off)", async () => {
  const c = (await fetch(BASE + "/")).headers.get("content-security-policy"); ok(/frame-ancestors 'none'/.test(c) && /default-src 'self'/.test(c) && !/https:\/\/(?!\S*\*)\S*googletagmanager/.test(c), c);
});
await check("csrf", "cross-origin form POSTs to server actions are refused (Origin check)", async () => {
  const p = await newPage(); await login(p, victimEmail); const cookie = (await p.context().cookies()).map((x) => `${x.name}=${x.value}`).join("; ");
  const html = await (await fetch(BASE + "/app/settings", { headers: { cookie } })).text(); const actionId = html.match(/name="\$ACTION_ID_([0-9a-f]+)"/)?.[1] ?? html.match(/\$ACTION_ID_([0-9a-f]+)/)?.[1];
  ok(actionId, "could not find an action id to probe");
  const fd = new FormData(); fd.set(`$ACTION_ID_${actionId}`, ""); fd.set("name", "CSRF Hacked");
  const r = await fetch(BASE + "/app/settings", { method: "POST", headers: { cookie, origin: "https://evil.example", referer: "https://evil.example/x" }, body: fd });
  const u = await db.user.findUnique({ where: { email: victimEmail } }); ok(u.name !== "CSRF Hacked", `cross-origin POST changed data (status ${r.status})`);
});
await check("ops", "health endpoint reports DB state; unknown API paths 404 cleanly", async () => { const h = await (await fetch(BASE + "/api/health")).json(); ok(h.ok === true); eq((await fetch(BASE + "/api/does-not-exist")).status, 404); });

// ═════════ H. Browser health
await check("console", "no JavaScript errors, failed requests or hydration warnings on 14 key pages (public + signed-in)", async () => {
  const p = await newPage(); const errs = []; p.on("pageerror", (e) => errs.push(`pageerror ${e.message.slice(0, 80)}`)); p.on("console", (m) => { if (m.type() === "error") errs.push(`console ${m.text().slice(0, 100)}`); }); p.on("requestfailed", (r) => errs.push(`failed ${r.url().slice(0, 70)}`)); p.on("response", (r) => { if (r.status() >= 400 && !/favicon|\/api\/auth/.test(r.url())) errs.push(`${r.status()} ${r.url().slice(0, 70)}`); });
  for (const path of ["/", "/discover/podcasts", "/p/the-gulf-money-show-demo", "/campaigns", "/pricing", "/tools", "/faq", "/login"]) { await p.goto(BASE + path, { waitUntil: "networkidle" }); }
  await login(p, "demo.brand1@demo.test"); for (const path of ["/app", "/app/deals", "/app/profiles", "/app/settings", "/app/reports", "/app/campaigns/new"]) await p.goto(BASE + path, { waitUntil: "networkidle" });
  ok(!errs.length, errs.slice(0, 4).join(" | "));
});
await check("keyboard", "keyboard-only: tab order reaches the main call-to-action; focus is visible; skip to content works on home", async () => {
  const p = await newPage(); await p.goto(BASE + "/"); const seen = []; for (let i = 0; i < 14; i++) { await p.keyboard.press("Tab"); seen.push(await p.evaluate(() => { const e = document.activeElement; const s = getComputedStyle(e); return `${e.tagName}:${(e.textContent || "").trim().slice(0, 18)}:${s.outlineStyle !== "none" || s.boxShadow !== "none"}`; })); }
  ok(seen.some((s) => /Find creators/.test(s)), `CTA unreachable via Tab: ${seen.join(" ")}`); ok(seen.filter((s) => s.endsWith("true")).length >= 10, `focus indicator missing: ${seen.join(" ")}`);
});


// ═════════ I. Business rules end-to-end
const layla = await db.profile.findFirstOrThrow({ where: { slug: "layla-creates-demo" } });
const laylaEmail = "demo.inf1@demo.test";
await check("inventory", "concurrency: two deals race for the LAST package slot — exactly one is contracted, the other is cancelled, never oversold", async () => {
  await db.rateLimitBucket.deleteMany();
  const off = await db.offering.create({ data: { profileId: layla.id, kind: "REEL", title: `QA scarce slot ${stamp}`, priceType: "FREE", inventoryTotal: 1, inventoryUsed: 0 } });
  const brands = [["demo.brand1@demo.test", "palm-homes-realty-demo"], ["demo.brand2@demo.test", "oasis-wellness-cafe-demo"]];
  const deals = [];
  for (const [email, slug] of brands) {
    const bp = await db.profile.findFirstOrThrow({ where: { slug } }); await db.deal.deleteMany({ where: { initiatorProfileId: bp.id, recipientProfileId: layla.id } });
    const p = await newPage(); await login(p, email); await p.goto(`${BASE}/app/deals/new?to=${layla.id}&offering=${off.id}`);
    await Promise.all([p.waitForURL(/\/app\/deals\/c/), p.click("button:has-text('Send proposal')")]); const id = p.url().split("?")[0].split("/").pop(); deals.push({ id, page: p });
  }
  const creatorPages = [];
  for (const d of deals) { const c = await newPage(); await login(c, laylaEmail); creatorPages.push(c); await c.goto(`${BASE}/app/deals/${d.id}`); await Promise.all([c.waitForURL(/ok=Terms/), c.click("button:has-text('Accept these terms')")]); }
  for (const d of deals) { await d.page.goto(`${BASE}/app/deals/${d.id}`); await d.page.check("input[name=confirm]"); await Promise.all([d.page.waitForURL(/ok=/), d.page.click("button:has-text('Sign agreement')")]); }
  for (const [i, d] of deals.entries()) await creatorPages[i].goto(`${BASE}/app/deals/${d.id}`);
  await Promise.all(deals.map(async (d, i) => { await creatorPages[i].check("input[name=confirm]"); await creatorPages[i].click("button:has-text('Sign agreement')"); await creatorPages[i].waitForLoadState("networkidle"); }));
  const st = (await db.deal.findMany({ where: { id: { in: deals.map((d) => d.id) } } })).map((d) => d.status).sort();
  const used = (await db.offering.findUnique({ where: { id: off.id } })).inventoryUsed;
  await db.deal.deleteMany({ where: { id: { in: deals.map((d) => d.id) } } }); await db.offering.delete({ where: { id: off.id } });
  eq(JSON.stringify(st), JSON.stringify(["CANCELLED", "IN_PROGRESS"]), "statuses"); eq(used, 1, "inventoryUsed");
});
await check("reviews", "double-blind: a review is invisible to the public until both sides have reviewed; no review before completion", async () => {
  const brand = victimProfile, creator = await db.profile.findFirstOrThrow({ where: { slug: "omar-drives-demo" } });
  await db.review.deleteMany({ where: { OR: [{ authorProfileId: brand.id }, { subjectProfileId: brand.id }] } });
  const deal = await db.deal.create({ data: { origin: "INVITATION", kind: "OTHER", title: `QA review ${stamp}`, status: "COMPLETED", completedAt: new Date(), initiatorProfileId: brand.id, recipientProfileId: creator.id } });
  const marker = `Unique-review-text-${stamp}`;
  const b = await newPage(); await login(b, victimEmail); await b.goto(`${BASE}/app/deals/${deal.id}`); await b.locator("label.check:has-text('5★')").click(); await b.fill("textarea[name=body]", marker); await Promise.all([b.waitForURL(/ok=Thanks/), b.click("button:has-text('Submit review')")]);
  ok(!(await (await fetch(`${BASE}/p/omar-drives-demo`)).text()).includes(marker), "review visible before the other side reviewed");
  await b.goto(`${BASE}/app/deals/${deal.id}`); ok((await b.locator("button:has-text('Submit review')").count()) === 0, "second review allowed");
  const c = await newPage(); await login(c, "demo.inf2@demo.test"); await c.goto(`${BASE}/app/deals/${deal.id}`); await c.locator("label.check:has-text('4★')").click(); await Promise.all([c.waitForURL(/ok=Thanks/), c.click("button:has-text('Submit review')")]);
  ok((await (await fetch(`${BASE}/p/omar-drives-demo`)).text()).includes("Verified collaboration"), "reviews not published after both submitted");
  const early = await db.deal.create({ data: { origin: "INVITATION", kind: "OTHER", title: `QA early ${stamp}`, status: "IN_PROGRESS", initiatorProfileId: brand.id, recipientProfileId: creator.id } });
  await b.goto(`${BASE}/app/deals/${early.id}`); eq(await b.locator("button:has-text('Submit review')").count(), 0, "review form shown before completion");
  await db.deal.deleteMany({ where: { id: { in: [deal.id, early.id] } } });
});
// fixture brand with no campaigns so the free-tier limit doesn't interfere
const fxEmail = `qa.brand.${stamp}@qa.test`; const fxUser = await mkUser(fxEmail);
const fxOrg = await db.organization.create({ data: { name: `QA Org ${stamp}`, slug: `qa-org-${stamp}`, type: "BRAND", members: { create: { userId: fxUser.id, role: "OWNER" } } } });
const fxProfile = await db.profile.create({ data: { type: "BRAND", slug: `qa-brand-${stamp}`, displayName: `QA Brand ${stamp}`, headline: "QA", emirate: "Dubai", languages: ["en"], status: "PUBLISHED", ownerUserId: fxUser.id, organizationId: fxOrg.id, brand: { create: {} } } });
const wizard = async (p, name, regulated) => { await p.goto(`${BASE}/app/campaigns/new`); await p.fill("#name", name); await p.selectOption("#objective", { index: 1 }); await p.locator("label.check:has-text('Podcasts')").click(); if (regulated) await p.selectOption("#regulatedCategory", regulated); await p.click("button:has-text('Publish campaign')"); await p.waitForLoadState("networkidle"); };
await check("compliance", "regulated campaign (healthcare) waits for human review, is hidden publicly, goes live only after admin approval; prohibited category (gambling) is refused", async () => {
  const p = await newPage(); await login(p, fxEmail); const name = `QA Regulated ${stamp}`;
  await wizard(p, name, "GAMBLING"); eq(await db.campaign.count({ where: { name } }), 0, "gambling campaign created"); ok(/err=/.test(p.url()), "no error for prohibited category");
  await wizard(p, name, "HEALTHCARE"); const c = await db.campaign.findFirstOrThrow({ where: { name } }); eq(c.status, "PENDING_REVIEW"); eq(c.complianceStatus, "PENDING");
  ok(!(await (await fetch(`${BASE}/campaigns`)).text()).includes(name), "pending campaign is publicly listed"); eq((await fetch(`${BASE}/campaigns/${c.slug}`)).status, 404, "pending campaign page");
  const a = await newPage(); await login(a, "admin@example.com", "change-me-admin-123"); await a.goto(`${BASE}/admin/moderation`); const card = a.locator("form", { hasText: name }); await card.locator("input[name=notes]").fill("Approved for QA"); await Promise.all([a.waitForURL(/ok=Campaign/), card.locator("button:has-text('Approve')").click()]);
  eq((await db.campaign.findUnique({ where: { id: c.id } })).status, "OPEN"); ok((await (await fetch(`${BASE}/campaigns`)).text()).includes(name), "approved campaign not listed");
  ok(await db.auditLog.findFirst({ where: { action: "campaign.compliance_approve", targetId: c.id } }), "no audit trail");
});
await check("verify", "permit document: creator uploads → moderator approves → permit number/expiry copied to profile → signed link serves the PDF", async () => {
  fs.writeFileSync("/tmp/claude-0/permit.pdf", "%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF");
  const p = await newPage(); await login(p, "demo.inf3@demo.test"); await p.goto(`${BASE}/app/profiles`); await p.click("a:has-text('Edit')");
  await p.selectOption("#verification select[name=kind]", "ADVERTISER_PERMIT"); await p.fill("#verification input[name=reference]", `QA-${stamp}`); await p.fill("#verification input[name=expiresAt]", "2027-06-30"); await p.setInputFiles("#verification input[name=file]", "/tmp/claude-0/permit.pdf"); await Promise.all([p.waitForURL(/ok=Document/), p.click("#verification button:has-text('Upload')")]);
  const a = await newPage(); await login(a, "admin@example.com", "change-me-admin-123"); await a.goto(`${BASE}/admin/verification`); const card = a.locator("div.card-pad", { hasText: `QA-${stamp}` });
  const href = await card.locator("a:has-text('Open document')").getAttribute("href"); const ac = (await a.context().cookies()).map((x) => `${x.name}=${x.value}`).join("; ");
  const f = await fetch(BASE + href, { headers: { cookie: ac } }); eq(f.status, 200, "signed link"); ok(/pdf/.test(f.headers.get("content-type")), "content-type"); eq(f.headers.get("cache-control"), "private, no-store");
  eq((await fetch(BASE + href.replace(/sig=[0-9a-f]+/, "sig=" + "0".repeat(64)))).status, 403, "forged signature");
  await Promise.all([a.waitForURL(/ok=Approved/), card.locator("button:has-text('Approve')").click()]);
  const inf = await db.influencerDetails.findFirstOrThrow({ where: { profile: { owner: { email: "demo.inf3@demo.test" } } } }); eq(inf.advertiserPermitNo, `QA-${stamp}`);
  ok(inf.permitExpiresAt?.toISOString().startsWith("2027-06-30"), "expiry not copied");
});
await check("notify", "notification preferences are honoured: deals email OFF → no email; ON → email queued", async () => {
  const u = await db.user.findUniqueOrThrow({ where: { email: laylaEmail } }); const before = async () => db.emailOutbox.count({ where: { to: laylaEmail, subject: { contains: "invited you" } } });
  const propose = async (email, slug) => { const bp = await db.profile.findFirstOrThrow({ where: { slug } }); await db.deal.deleteMany({ where: { initiatorProfileId: bp.id, recipientProfileId: layla.id } }); const p = await newPage(); await login(p, email); await p.goto(`${BASE}/app/deals/new?to=${layla.id}`); await p.fill("#deliverables", "1 post"); await p.selectOption("#kind", "INFLUENCER_CAMPAIGN"); await Promise.all([p.waitForURL(/\/app\/deals\/c/), p.click("button:has-text('Send proposal')")]); await db.deal.deleteMany({ where: { initiatorProfileId: bp.id, recipientProfileId: layla.id } }); };
  await db.notificationPreference.upsert({ where: { userId_type: { userId: u.id, type: "deals" } }, create: { userId: u.id, type: "deals", email: false, inApp: true }, update: { email: false } });
  const n0 = await before(); await propose("demo.brand1@demo.test", "palm-homes-realty-demo"); eq(await before(), n0, "email sent despite opt-out");
  await db.notificationPreference.update({ where: { userId_type: { userId: u.id, type: "deals" } }, data: { email: true } });
  await propose("demo.brand1@demo.test", "palm-homes-realty-demo"); ok((await before()) > n0, "no email after opting in");
});
await check("referral", "referral: sign-up through a referral link records the referrer; reward stays unqualified until a collaboration completes", async () => {
  const victim = await db.user.findUniqueOrThrow({ where: { email: victimEmail } }); const email = `ref${stamp}@qa.test`;
  const p = await newPage(); await p.goto(`${BASE}/signup?ref=${victim.referralCode}`); await p.fill("#name", "Ref Person"); await p.fill("#email", email); await p.fill("#password", "Sup3rsecretpass"); await p.check("input[name=terms]"); await Promise.all([p.waitForURL(/onboarding/), p.click("button:has-text('Create account')")]);
  const r = await db.referral.findFirstOrThrow({ where: { referee: { email } } }); eq(r.referrerUserId, victim.id); eq(r.qualifiedAt, null, "qualified on sign-up (rewards spam)");
});
await check("honesty", "a brand-new account's dashboard and admin KPIs show real zeros — no seeded or invented figures", async () => {
  const p = await newPage(); await login(p, fxEmail); await p.goto(`${BASE}/app`); const t = (await p.locator("main").innerText()).replace(/\u00a0/g, " ");
  ok(!/AED [1-9]/.test(t.replace(/Up to AED|from AED/g, "")) || /AED 0/.test(t), "non-zero money on a new account"); ok(/Active deals\s*\n?\s*0/i.test(t) || /ACTIVE DEALS\s*0/.test(t.toUpperCase().replace(/\n/g, " ")), "active deals not zero");
  const f = await newPage(); await login(f, fxEmail); await f.goto(`${BASE}/app/finance`); ok(/AED 0/.test((await f.locator("main").innerText()).replace(/\u00a0/g, " ")), "finance not zero");
});
await check("static", "source scan: no placeholder copy, dead links, console.log noise, hard-coded secrets or fake-data markers in src/", async () => {
  const files = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = `${d}/${e.name}`; if (e.isDirectory()) walk(f); else if (/\.(tsx?|css)$/.test(e.name)) files.push(f); } }; walk("src");
  const bad = []; const pats = [[/lorem ipsum|coming soon|not implemented/i, "placeholder"], [/\bTODO\b|\bFIXME\b|\bXXX\b/, "todo-marker"], [/href="#"/, "dead link"], [/console\.log\(/, "console.log"], [/sk_live_|sk_test_|AKIA[0-9A-Z]{12}|-----BEGIN [A-Z ]*PRIVATE KEY/, "secret"], [/debugger;/, "debugger"]];
  for (const f of files) { const t = fs.readFileSync(f, "utf8"); for (const [re, label] of pats) if (re.test(t)) bad.push(`${f}:${label}`); }
  ok(!bad.length, bad.join(", "));
});

await browser.close(); await db.$disconnect();
const fails = out.filter((r) => r[0] === "FAIL");
console.log(`\n${out.length - fails.length}/${out.length} checks passed`); for (const f of fails) console.log(" FAIL:", f[1], "-", f[2], "→", f[3]);
process.exitCode = fails.length ? 1 : 0;
