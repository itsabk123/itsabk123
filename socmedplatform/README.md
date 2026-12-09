# Majlis — UAE creator, podcast & brand collaboration marketplace

A working multi-sided marketplace where **brands, podcast hosts, podcast guests, influencers and agencies** discover each other, agree terms, sign, pay, deliver, measure and review — with UAE specifics built in (seven emirates, AED/VAT, Asia/Dubai time, Arabic RTL, UAE Media Council advertiser-permit workflow).

"Majlis" is a working name — change it with `NEXT_PUBLIC_SITE_NAME`.

**Stack:** Next.js 15 (App Router, server actions) · React 19 · TypeScript · Tailwind · PostgreSQL + Prisma · Vitest + Playwright.

## Quick start

**Running it on a machine that already runs other things? Follow [LOCAL_SETUP.md](LOCAL_SETUP.md).** It uses isolated ports (app 3107, database 55432) and its own Docker container.

```bash
cp .env.example .env
npm run db:up                 # isolated Postgres container on 127.0.0.1:55432
npm install
npm run setup                 # migrations + super-admin + labelled demo profiles
npm run dev                   # http://localhost:3107
```
- Admin: `admin@example.com` / `change-me-admin-123` (local only — set `ADMIN_EMAIL`/`ADMIN_PASSWORD`)
- Demo users: `demo.brand1@demo.test`, `demo.inf1@demo.test`, `demo.hostfin@demo.test`, `demo.guest2@demo.test`… password `demo-password-123`
- Payments default to a **sandbox** provider (no real money); set `PAYMENT_PROVIDER=stripe` for live.

## Tests
```bash
npm test                       # 52 unit + integration tests
npm run build && npm start     # then, with ALLOW_SANDBOX_PAYMENTS=1 in .env:
npm run test:e2e               # 21-step core business flow
npm run test:e2e2              # 18-step test of the newer features + accessibility
npm run test:qa                # 49-check adversarial QA sweep (security, permissions, money, concurrency)
npm run test:perf              # mobile slow-network test
npm run test:load              # concurrency test
npm run doctor                 # checks your configuration
```

## What's inside
Discovery with explainable match scores · campaign wizard with compliance review · unified deal pipeline (invite / apply / pitch / package request) with counter-offers · generated agreements with e-acceptance · provider-verified payments, held payouts, refunds, disputes · deliverable approval · bookings with timezone-aware slots and .ics · messaging, CRM, saved searches & alerts · tracked links & sourced metrics · double-blind reviews · teams, agencies & consent-based talent management · admin console (KPIs, marketplace health, verification, moderation, finance, pricing config, CMS, audit).

See [`docs/`](docs/README.md) for research, business model, PRD, architecture, security, testing, deployment and launch plan.

## Added in the completion pass
Two-step login (TOTP + backup codes, enforceable for admins) · Google sign-in · YouTube channel verification (API-verified audience data) · S3/R2 storage + ClamAV scanning · SMTP email · Stripe Billing subscriptions · WhatsApp (opt-in, verified phone) and web-push alerts · website-ownership verification (SSRF-hardened) · media-kit generator · free calculators · marketplace price ranges & negotiation hints (real data only) · consented enquiry form · message attachments · agency/white-label reports + CSV · NPS · redirect manager · consent-gated analytics · Arabic RTL dashboard shell · retention jobs · `npm run doctor`, Dockerfile, production compose, CI.

## Hosting
Need to put this on a website? Read [docs/10-hosting-guide.md](docs/10-hosting-guide.md). It runs on Node.js + PostgreSQL, not on PHP-only shared hosting.

## Honest limitations
See [docs/11-completion-status.md](docs/11-completion-status.md) and the [QA readiness report](docs/12-qa-readiness-report.md) for the full list. In short:
legal pages and the agreement template are drafts for UAE counsel review · only YouTube is API-verified (Instagram/TikTok/LinkedIn need app review) · live Stripe, Google, WhatsApp and push need your credentials · Arabic covers the public site and dashboard shell, not every form · creator payouts are paid manually by finance until a payout rail is confirmed.
