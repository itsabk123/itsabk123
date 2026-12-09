# 12 · QA / QC readiness report

**Scope:** the complete application in `socmedplatform/` at commit time of this report.
**Method:** every suite below was run against the **final production build** on a **brand-new database built only from the migrations + seed** (so a fresh install is proven, not assumed).
**Not covered by this report:** anything that needs your accounts, real users or a real domain — see "What this QA could not verify".

## 1. Verdict

| | |
|---|---|
| **Engineering / functionality** | **Ready** for a closed staging test |
| **Overall launch readiness** | **Not yet ready for public launch.** Ready for a **private beta on staging** once hosting is chosen and keys are added. Public launch is blocked by items that are decisions, legal sign-off and external accounts — not by known code defects. |

## 2. Test inventory (all passing on the final build)

| Suite | Count | What it proves |
|---|---|---|
| Type check (`tsc --strict`) | clean | |
| Lint (ESLint, Next + TypeScript rules) | clean | |
| Unit + integration (Vitest) | **52** | Business rules, TOTP (RFC 6238 vectors), money, JSON-LD safety, SSRF guard, S3 driver vs a real S3-compatible server, SMTP vs a real SMTP server, ClamAV protocol |
| Browser E2E – core flow | **21 steps** | Sign-up → profile → discovery → deal → contract → payment → delivery → review → payout; tenant isolation; mobile |
| Browser E2E – features | **18 steps** | 2FA, disputes/refunds, bookings, attachments, subscriptions, enquiries, uploads, redirects, SSRF, reports, Arabic RTL, axe accessibility, mobile overflow on 17 pages |
| **Adversarial QA sweep** | **49 checks** | Spec coverage, SEO, links, auth, throttling, permission matrix, cross-account access, XSS/SQLi, uploads, money invariants, webhooks, concurrency, double-blind reviews, compliance workflow, jobs, privacy, headers, CSRF, console errors, keyboard, source scan |
| Scale correctness (4,013 profiles / 15,000 deals) | **14 checks** | Counts, pages, sort order and filters match the database exactly |
| Accessibility (axe-core WCAG 2.1 A/AA) | 15 pages, 0 serious/critical | |
| Performance – slow network (mobile, 4× CPU, Slow 4G) | 6 pages | FCP/LCP 0.56–0.62 s, CLS 0 |
| Performance – load, small data (25 concurrent) | 8 pages | worst p97.5 = 817 ms, 0 failures |
| Performance – load, large data (15 concurrent) | 14 pages | single-user ≤ 268 ms; p97.5 ≤ 2.4 s; 0 failures |
| Backup → restore drill | 65 tables | identical row counts after restore |
| Docs | all relative links resolve; every `npm run` in docs exists | |

Re-run everything: `npm run test:all` (needs a running production build; see `docs/07-testing.md`).

## 3. Defects found by this QA pass (all fixed and re-tested)

| # | Severity | Defect | Fix |
|---|---|---|---|
| 1 | **High** | **Stored XSS:** a creator name containing `</script>` broke out of the page's structured-data block and executed in every visitor's browser | Structured data is now serialised with `<`, `>`, `&`, U+2028/9 escaped; unit-tested |
| 2 | **High** | **Discovery wrong beyond 300 profiles:** with 1,203 podcasts the page said "300 results", stopped at 13 of 51 pages and sorted only a recent slice | Count, sort and paging moved into the database (new indexed columns + backfill migration); relevance views rank the best 400 candidates and say so; verified against SQL at scale |
| 3 | **High (dependencies)** | `npm audit`: **32 advisories, 19 critical** (an old pinned AWS SDK pulled a vulnerable XML parser; old nodemailer/undici) | Upgraded AWS SDK, nodemailer, undici, postcss; removed unused `zod` → **7 remain** (see §5) |
| 4 | Medium | Admin pages over-exposed data: finance staff could read user/moderation/config pages; moderators could read finance/config | Per-page least-privilege checks; role matrix is now a test (4 roles × 9 pages) |
| 5 | Medium | Data export included the user's encrypted 2FA seed and backup-code hashes | Secrets stripped from export; tested |
| 6 | Medium | A very large price leaked a raw database error to the end user | `UserError`/`safeMessage`: only intended messages are shown, everything else is logged and replaced with a generic message |
| 7 | Medium | Invalid, negative or non-numeric prices silently became a **free (AED 0) proposal**; no upper limit (overflow above ~AED 21 M) | Strict money parsing everywhere (max AED 10 M), friendly errors, nothing stored; unit + browser tested |
| 8 | Medium | Changing your password in Settings did not sign out other devices (reset did) | Other sessions are revoked, current kept; tested with two live sessions |
| 9 | Low | Per-IP login limit (20/15 min) would lock out offices or mobile carriers sharing one IP | Raised to 60; per-account limit (8) remains the brute-force defence |
| 10 | Low | No lint gate; hooks-rule misnaming (`useS3`), internal `<a>` links causing full reloads | ESLint added and clean; fixed |

Found and fixed in the **previous** QA rounds (kept here for the record): ClamAV reply parsing rejected every clean file; WCAG colour-contrast failures; home page sideways scroll on phones (twice); two SSRF paths (website verification DNS-rebinding, web-push endpoint).

## 4. Readiness by department

Legend: ✅ ready · 🟡 ready with conditions · 🔴 blocked / not built

### Engineering — ✅
Typed, linted, modular monolith; 4 migrations apply from zero; 87 automated checks plus 39 browser steps. No known open functional defects. Residual engineering debt: Next 15 → 16 and Prisma 6 → 7 are future major upgrades (§5); single-process architecture is right for the target scale.

### QA — 🟡
Strong automated coverage including adversarial and scale tests. **Gaps:** only Chromium was exercised (no Safari/Firefox, no physical iPhone/Android); no manual exploratory testing by humans; no user-acceptance testing with real brands/hosts/creators.

### Security — 🟡
Verified: sessions, CSRF (cross-origin POST refused), XSS (stored/reflected/JSON-LD), SQL injection, SSRF (+DNS rebinding), IDOR across 8 resource types, rate limiting, 2FA, signed private files, webhook signature/idempotency, headers/CSP, upload hardening, secret scan. **Conditions before public launch:** independent penetration test; `REQUIRE_ADMIN_2FA=1` and real secrets; WAF/CDN rate limiting in front (app-level limits only protect logins/forms). **Known low risks:** TOTP codes are replayable within their ~90 s window; sign-up reveals whether an email is registered (common trade-off).

### Data & database — ✅
Relational schema with constraints and indexes; integrity invariants tested (no oversold inventory, no review before completion, no over-refund, no payout before completion); backup/restore drill passed; 4,013-profile/15,000-deal dataset performs within budget. **Condition:** managed Postgres with automated backups + point-in-time recovery, and a monthly restore test.

### Payments & finance — 🔴 (for live money) / ✅ (for sandbox)
Verified: webhook signature checks, replay/parallel idempotency, commission + VAT ledger balances, refunds, payout guards (never before completion or during a dispute), dispute resolution, invoices/receipts. **Not verified / not built:** live Stripe (needs your keys); **no tax invoice is generated to creators for the platform's fee** (only a receipt to the payer) — your accountant must confirm UAE VAT invoicing; no payee bank-detail collection (payouts are recorded manually); the Stripe Connect UAE requirement (trade licence per payee) is unresolved. Commission and plan prices are **placeholders**.

### Legal & compliance — 🔴
Workflows built and tested: advertiser-permit fields + expiry reminders, document verification, regulated-category human review, prohibited categories, consent capture, data export/deletion, audit trail. **Blocked:** Terms, Privacy, Cookie policy, Guidelines, Disputes policy and the agreement template are **drafts** — UAE counsel must review them, plus the "collection and release of funds" model and PDPL obligations. Re-check the UAE Media Council permit rules on the official site (rules have been changing).

### Trust & safety / operations — ✅
Reports, blocking, spam holding, fraud flags (human review only), moderation queue, disputes, audit log, verification queue — all exercised. **Condition:** staff procedures (who reviews what, SLAs) are yours to define.

### DevOps / infrastructure — 🟡
Hosting guide, `npm run doctor`, Dockerfile, production compose, CI workflow, scheduled jobs (idempotent, tested). **Not verified:** the Docker image and CI workflow have never been executed (no Docker daemon / no GitHub runner here); no deployed environment exists yet. **Not built:** error tracking (e.g. Sentry), uptime alerts, log aggregation, a staging→production promotion process.

### Performance — ✅
Within the budgets set in this report (see §2). Honest limits: measured on one shared 4-core machine with a local database; relevance-ranked views score 400 candidates in memory (fine to ~10 k profiles per niche; move to a search index after that).

### Design, UX & accessibility — 🟡
Axe clean on 15 pages, keyboard path to the main call to action verified, 17 pages free of sideways scroll at 375 px, RTL layout verified for the dashboard shell. **Gaps:** axe finds only a share of accessibility issues — a manual screen-reader pass (VoiceOver/NVDA) is still needed; Arabic copy needs native-speaker review; only the shell, navigation and dashboard home are translated (forms and admin are English).

### Marketing, SEO & growth — ✅
All 26 required public pages exist with one H1, unique titles/descriptions; sitemap excludes demo/thin pages; filtered pages `noindex`; structured data valid and now injection-safe; referral rewards only after a completed collaboration; consent-gated analytics. **Conditions:** real content (blog, case studies — none are fabricated); submit sitemap to Search Console after launch.

### Customer success & support — 🟡
Notifications with preferences, onboarding checklist, assisted-matchmaking prompts, NPS capture. **Not built:** a ticketing/help-desk integration; support currently = the contact form inbox in admin.

### Documentation — ✅
12 documents, all links valid, all referenced commands exist; hosting guide written for your shared-hosting situation.

## 5. Dependency security posture (after fixes)

7 advisories remain in production dependencies, all **accepted with reasons** (none is reachable through user input in this app):
- **Prisma tooling chain** (`@prisma/config` → `effect`, `deepmerge-ts`; 4 findings): used by the CLI during migrations, not while serving requests. Fix requires Prisma 7+ (major upgrade).
- **Next.js bundled PostCSS** (2 findings): build-time CSS processing of our own stylesheet. Fix requires Next 16 (major upgrade).
- **zod 3.x inside the Anthropic SDK** (1 finding): not used with untrusted collections.
Plan: schedule the Next 16 / Prisma 7 upgrades as a dedicated task after launch; re-run `npm audit` monthly.

## 6. What this QA could not verify

Real Stripe / Google / WhatsApp / push / SMTP-provider / ClamAV-daemon behaviour · the Docker image · CI on GitHub · behaviour on real phones and other browsers · email deliverability (SPF/DKIM) · behaviour under hundreds of *simultaneous real* users on production hardware · screen-reader experience · legal sufficiency of any text · the market itself (no real users have tried it).

## 7. Go-live gates (in order)

1. Choose hosting and deploy to **staging** (`docs/10-hosting-guide.md`); run `npm run doctor`, then `npm run test:all` against staging.
2. Add real keys (Stripe, SMTP, R2); set `REQUIRE_ADMIN_2FA=1`; remove sandbox payments.
3. Counsel signs off legal documents and the payment model; accountant signs off VAT/invoicing; set real prices.
4. Independent penetration test; fix findings.
5. Private beta (≈20 hosts/creators + 10 brands) with human support; watch the Marketplace-health and dispute dashboards.
6. Add error tracking and uptime alerts; confirm backups and a restore.
7. Public launch.
