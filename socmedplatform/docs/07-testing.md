# 07 · Testing

| Suite | Command | Covers |
|---|---|---|
| Unit + integration (Vitest, 52 tests) | `npm test` | Matching · fees/VAT · deal state machine · contracts · time/slots · liquidity · fraud · compliance · **TOTP vectors** · field encryption & signed cookies · market pricing · **SSRF guard (incl. DNS-rebinding defence)** · CSV injection · push allowlist · file sniffing · **S3 driver vs a real S3-compatible server** · **SMTP vs a real SMTP server** · **ClamAV protocol** |
| Browser E2E #1 (21 steps) | `npm run test:e2e` | Core marketplace flow: auth, onboarding, discovery, deal, contract, payment, delivery, tracked link, approval, reviews, tenant isolation, admin payout, multi-role, mobile |
| Browser E2E #2 (17 steps) | `npm run test:e2e2` | 2FA, disputes & refunds, NPS, bookings, attachments, subscriptions, enquiries, media kit & calculators, image upload, redirects, SSRF, reports, Arabic RTL, **axe accessibility** |
| Slow network | `npm run test:perf` (`NET=3g` for 3G) | Mobile viewport, CPU 4× slower, throttled network: FCP, LCP, CLS, bytes |
| Load | `npm run test:load` | Concurrent connections against public and signed-in pages |
| **Adversarial QA sweep (49 checks)** | `npm run test:qa` | Permission matrix, cross-account access, XSS/SQLi/CSRF/open-redirect, money invariants, concurrency, compliance workflow, headers, SEO, link crawl, privacy |
| **Scale** | `npm run test:scale` (scratch DB!) | Seeds ~4 k profiles / 15 k deals / 100 k events, checks counts/sorting/paging against SQL, measures latency |
| Types / Lint | `npm run typecheck` · `npm run lint` | |
| Deployment self-check | `npm run doctor` | Env/DB/readiness report |

Run the browser suites against a **production build** (`npm run build && npm start`) with `ALLOW_SANDBOX_PAYMENTS=1`, after `npm run db:seed:demo`. Playwright is resolved from a global install (`npm i -g playwright`). CI (`.github/workflows/ci.yml`) runs everything on every push.

Full results and defect log: [12-qa-readiness-report.md](12-qa-readiness-report.md).
