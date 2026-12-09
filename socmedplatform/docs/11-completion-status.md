# 11 · Completion status (honest)

Last full verification: see [12-qa-readiness-report.md](12-qa-readiness-report.md) — typecheck + lint clean · 52 unit/integration tests · browser suites 21/21 + 18/18 · 49/49 adversarial checks · scale tests on 4 k profiles / 15 k deals · axe clean on 15 pages.

## Built and tested here
| Area | What was verified |
|---|---|
| Marketplace core (profiles, discovery, matching, campaigns, deals, contracts, payments, deliverables, reviews, CRM, messaging) | `flow.mjs` 21 steps |
| Disputes → pause payout → admin refund / release; NPS; bookings (slots, reschedule, .ics, cancel); attachments (participants only); subscriptions (sandbox provider, event-driven); enquiries; media kit; calculators; image upload; redirects; reports + CSV; Arabic RTL dashboard shell; SSRF guard; Google sign-in fallback | `flow2.mjs` 17 steps |
| Two-step login | RFC 6238 test vectors (unit) + full browser flow incl. single-use backup codes and encrypted-at-rest secret |
| S3/R2 storage driver | Integration test against an in-process S3-compatible server: put/get/presign/delete, disguised & oversize rejection |
| SMTP delivery | Integration test against a local SMTP server; failure path |
| ClamAV protocol | Test against a stand-in clamd (caught and fixed a NUL-terminator bug); fail-closed when scanner down |
| Accessibility | axe-core WCAG 2.1 A/AA: 0 serious/critical on 15 pages (found and fixed real contrast failures) |
| Mobile, slow network (Chrome throttling, 4× CPU) | Slow 4G: FCP/LCP 0.54–0.64 s, CLS 0 · Slow 3G: ~1.4–1.5 s |
| Load (single Node process, 4-core sandbox, local DB, 25 concurrent connections) | 70–118 req/s per page, worst p97.5 719 ms, 0 failed requests |

## Built but needs your credentials to run for real (not exercisable in the sandbox)
Stripe live payments and Stripe Billing subscriptions (adapter written to Stripe's documented REST/webhook formats; sandbox provider exercises the same code path) · Google OAuth (sign-in + YouTube channel verification) · web push (VAPID keys) · WhatsApp Cloud API (approved template + token) · real ClamAV daemon · Resend · PostHog/GA4 (consent-gated) · Docker image and compose files (written, not built here).

## Not built (deliberately or blocked)
- **Instagram / TikTok / LinkedIn audience verification** — needs Meta/TikTok/LinkedIn app review and business-account connections; only YouTube is wired. Everything else stays labelled "self-reported".
- **Paid lead-generation product** — legally sensitive (consent, transparency); enquiries with explicit consent are built, pay-per-lead is not.
- **Full Arabic translation of every screen** — navigation, marketing home, dashboard shell and dashboard home are translated and RTL-correct; long forms and admin remain English.
- **Programmatic SEO landing pages** — intentionally none (thin-content risk); filtered pages are `noindex`, one canonical page per type.
- **Automated payouts to creators** — finance pays manually unless/until Stripe Connect (UAE trade-licence requirement) or another payout rail is confirmed.
- **Redis / dedicated search engine** — not needed at launch scale (Postgres-backed rate limits and search); add when metrics show the need.

## Needs a human decision
UAE legal review (terms, privacy, agreement template, collection-agent model, VAT) · real prices and commission · payment provider choice · up-to-date check of advertiser-permit rules · brand name · which hosting option.

## Known limits
TOTP codes can be replayed within their ~90-second window (standard for TOTP without server-side step tracking) · load figures are single-process on a shared sandbox, not a production benchmark · sandbox payments are blocked in production unless `ALLOW_SANDBOX_PAYMENTS=1`.
