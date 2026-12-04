# 10 · Hosting guide — what to use, and how, if you already have shared hosting

## The short version
Majlis is a **Node.js application with a PostgreSQL database**. Ordinary shared hosting (the cPanel/PHP kind, including most "Pro" plans) is built for PHP and MySQL, so it usually **cannot run this app**. You do not need to move your existing sites. Run Majlis somewhere else and point a **subdomain** at it — e.g. `staging.rundamlabs.com`. Your current sites are untouched.

| Option | Cost (typical) | Setup time | Best for | Verdict |
|---|---|---|---|---|
| **A. Vercel + Neon (Postgres) + Cloudflare R2 (files)** | Free tiers to start | 45–90 min | Staging and early launch | **Recommended** |
| **B. A small VPS with Docker** (Hetzner, DigitalOcean, etc.) | ~US$5–12/month | 2–4 h | Full control, one bill | Good |
| **C. Your shared host, *if* it offers "Setup Node.js App" **and** PostgreSQL** | included | 1–3 h + risk | Only if both are present | Check first (see below) |
| D. Shared hosting with PHP/MySQL only | — | — | — | **Won't work** |

### Can my shared host do it? (2-minute check)
Log in to cPanel and look for **both**: (1) "Setup Node.js App" (CloudLinux Node.js Selector) offering **Node 20 or newer**, and (2) **PostgreSQL Databases**. If PostgreSQL isn't there (many hosts only offer MySQL), stop — use option A or B. Even when both exist, `npm run build` needs ~1.5–2 GB RAM, which shared plans often cap; you would build on your own computer and upload the result. Ask support: *"Do you support a long-running Node.js 20 app and PostgreSQL 14+ on this plan?"*

---

## Option A — Vercel + Neon + Cloudflare R2 (recommended for staging)

You will create three free accounts and copy a few values. Nothing here touches your existing hosting except one DNS record.

### 1. Database (Neon)
1. neon.tech → new project → region closest to you (e.g. Frankfurt or Bahrain-adjacent) → copy the **connection string** (it starts with `postgresql://…`). Use the *pooled* string if offered.
2. On your own computer (Node 20+ installed), in the `socmedplatform` folder:
```
cp .env.example .env
```
   Put the Neon string in `.env` as `DATABASE_URL`, then run:
```
npm install
npm run db:deploy
npm run db:seed          # admin + plans (use db:seed:demo for labelled demo profiles on staging)
```
   For the admin login set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` before seeding.

### 2. File storage (Cloudflare R2 — free 10 GB)
Cloudflare dashboard → R2 → create bucket `majlis-files` → *Manage API tokens* → create a token with **Object Read & Write** → note **Access Key ID**, **Secret**, and the **S3 endpoint** (`https://<account>.r2.cloudflarestorage.com`). Keep the bucket **private**.

### 3. Email
Use any SMTP mailbox — including one from your existing hosting (cPanel → Email Accounts → "Connect devices" shows host/port/user). Set `SMTP_HOST`, `SMTP_PORT` (587, or 465 with `SMTP_SECURE=1`), `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM="Majlis <no-reply@yourdomain.com>"`. For better deliverability use Brevo/Resend/SES and add the SPF/DKIM records they give you.

### 4. Deploy (Vercel)
1. vercel.com → *Add New → Project* → import the GitHub repo → **Root Directory: `socmedplatform`**.
2. *Environment Variables* — add:

| Name | Value |
|---|---|
| `DATABASE_URL` | the Neon string |
| `APP_URL` | `https://staging.rundamlabs.com` |
| `APP_SECRET` | output of `openssl rand -base64 32` |
| `CRON_SECRET` | another random string |
| `PAYMENT_PROVIDER` | `sandbox` |
| `ALLOW_SANDBOX_PAYMENTS` | `1` (staging only) |
| `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT` | from R2 |
| `SMTP_*`, `EMAIL_FROM` | from step 3 |
| `REQUIRE_ADMIN_2FA` | `1` |

3. Deploy. `vercel.json` schedules the daily job at 03:00 UTC (Vercel's free Hobby plan allows once a day). For reminders every 30–60 minutes, use Vercel Pro or any external scheduler (e.g. cron-job.org) calling `POST https://<host>/api/jobs` with header `Authorization: Bearer <CRON_SECRET>`.

### 5. Point your subdomain at it
Vercel → Project → *Domains* → add `staging.rundamlabs.com`. It shows a **CNAME** (or A) record. In your current DNS panel (your shared host's DNS Zone Editor, or wherever the domain's nameservers are) add that single record. Nothing else changes; existing sites keep working.

### 6. Check it
```
npm run doctor
```
(run locally with the same variables in `.env`) lists anything missing. Then log in as the admin, open **Admin → Audit & system** to see a live status panel, and run through the flow with two browsers.

---

## Option B — a VPS with Docker (full control)
1. Create an Ubuntu 22.04/24.04 server (2 GB RAM is plenty), point an **A record** for your domain/subdomain at its IP.
2. Install Docker (`curl -fsSL https://get.docker.com | sh`), clone the repo, `cd socmedplatform`.
3. `cp .env.example .env.production` and fill it (as in the table above, plus `POSTGRES_PASSWORD`; `DATABASE_URL` is set for you in the compose file). Files can stay on local disk here (a Docker volume), or use R2 as above.
4. ```
   DOMAIN=staging.rundamlabs.com docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
   docker compose -f docker-compose.prod.yml exec app npm run db:seed
   ```
   Caddy obtains and renews the HTTPS certificate automatically. Migrations run on every start.
5. Scheduled jobs: add a cron entry: `*/30 * * * * curl -s -X POST -H "Authorization: Bearer $CRON_SECRET" https://staging.rundamlabs.com/api/jobs`.
6. Backups: `docker compose exec db pg_dump -U majlis majlis | gzip > backup-$(date +%F).sql.gz` daily, copied off the server; test a restore monthly.

> The Docker image and compose files were written to the standard patterns but could not be built in the sandbox this app was developed in (no Docker daemon). Treat the first deploy as a test.

## Option C — cPanel "Setup Node.js App" (only if the check above passes)
1. Build on your computer: `npm ci && npm run build`, then zip `.next`, `public`, `prisma`, `package.json`, `package-lock.json`, `next.config.mjs` (not `node_modules`, not `.env`).
2. cPanel → *Setup Node.js App* → Node 20+, application root e.g. `majlis`, startup file `server.js`. Create `server.js`:
```js
const { createServer } = require("http");
const next = require("next");
const app = next({ dev: false });
const handle = app.getRequestHandler();
app.prepare().then(() => createServer((req, res) => handle(req, res)).listen(process.env.PORT || 3107));
```
3. Upload, click *Run NPM Install*, add the environment variables in the same screen, create a PostgreSQL database + user in cPanel, set `DATABASE_URL`, run migrations from your computer against it (if the DB allows remote connections) or via the cPanel terminal: `npx prisma migrate deploy && npm run db:seed`.
4. Create a subdomain pointing to the app root. If any step is unavailable, switch to option A.

---

## Going live checklist (do not skip)
- [ ] `PAYMENT_PROVIDER=stripe`, live keys, webhook `https://<host>/api/webhooks/payments/stripe` with events `checkout.session.completed`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `customer.subscription.updated`, `customer.subscription.deleted`. Remove `ALLOW_SANDBOX_PAYMENTS`.
- [ ] Stripe Connect/UAE: confirm with Stripe whether your entity can hold funds and pay out creators; many creators lack a UAE trade licence — until resolved, finance pays creators manually (the admin finance page supports this).
- [ ] UAE counsel has reviewed Terms, Privacy, the agreement template, the payment/collection-agent model and VAT treatment (set your TRN in Admin → Pricing).
- [ ] Real commission and plan prices set in Admin (defaults are placeholders).
- [ ] `REQUIRE_ADMIN_2FA=1`; every admin has two-step login enabled; default admin password changed.
- [ ] Email delivering (send yourself a password reset); SPF + DKIM set.
- [ ] R2/S3 bucket private; `CLAMD_HOST` set if you run ClamAV.
- [ ] Backups on and a restore tested.
- [ ] Remove demo data (never run `db:seed:demo` on production).
- [ ] Re-check the UAE Media Council advertiser-permit rules on the official site and update Guidelines.
