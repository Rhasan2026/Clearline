# Clearline

**Compliance-first multi-tenant SMM, CRM, and HRM SaaS** built on React, Vite, Express, and Firebase (Authentication & Firestore).

Clearline helps digital agencies manage social publishing, messaging-window replies, comment-to-CRM lead pipelines, and staff attendance/payroll in a single workspace—while enforcing official platform API rules and twelve automated compliance invariants (`INV-0.1–0.3`, `INV-1–10`).

---

## Core Modules

- **Landing Page & Auth (`#/landing`)** — SaaS marketing page, interactive §11.2 compliance decision-tree probe, walkthrough request form, and unified Sign-In / Sign-Up modal (**Google OAuth**, **GitHub OAuth**, **Microsoft OAuth**, **Email/Password**, password reset, and email verification gate).
- **Overview & 7-Step Demo (`#/overview`)** — Live workspace telemetry, full 6-platform sample agency seeding (6 encrypted accounts, 4 rules, 4 posts, 3 traceable CRM contacts, 4 deals, 3 outbound audit actions, 2 webhook logs, 1 incident, 3 HRM employees, 3 shifts, 4 tasks, 3 YouTube quota buckets), and the §14.4 seven-step compliance verification pipeline with 4 one-click scenarios (**Happy Path**, **Quarantine**, **Red-Line Block**, **Expired Window**) and optional auto-CRM deal creation.
- **Analytics & Reports (`#/analytics`)** — Cross-platform KPIs across all 6 supported networks, compliance pass rates, CRM funnel metrics, and CSV exports (formula-injection hardened).
- **Content Calendar (`#/calendar`)** — Multi-platform post composer, draft/schedule/duplicate workflow, client approval status, and TikTok pre-audit privacy locks (`SELF_ONLY`).
- **Inbox & Quarantine (`#/inbox`)** — Unified comment/DM inbox, human quarantine approval queue, outbound audit log, and one-click **To CRM** contact conversion.
- **CRM Pipeline (`#/crm`)** — Five-stage Kanban deal board, traceable `triggerEventId` contacts, deal creation, and CSV export.
- **HRM & Payroll (`#/hrm`)** — Staff roster, live clock-in/out shifts, inline edits, platform-linked tasks, and gross-pay CSV export.
- **Rules & Filter Lab (`#/rules`)** — Deterministic text normalization (NFKC, zero-width stripping, leetspeak folding), keyword rule tester, and 5-stage content moderation filter with optional server-side Gemini Step 4 review.
- **Accounts & Quota (`#/accounts`)** — AES-256-GCM encrypted OAuth token vault inspector, key rotation, Meta 24h/7d window guards, and YouTube PT-day quota tracking (`10,000/day` + isolated `100/day` buckets).
- **API Explorer (`#/explorer`)** — Interactive tester for official OAuth authorize URLs and read-only YouTube Data API v3 lookups (server-proxied so credentials never reach the browser).
- **Client Portal (`#/portal`)** — Reversible post approval and change-request view for client reviewers.
- **Billing (`#/billing`)** — Software-only seat and workspace plan catalog (`INV-0.3` scanned against forbidden engagement billing terms).
- **Blueprint & Review (`#/blueprint`)** — Live static invariant scanner, refusal decision-tree checker, and downloadable App Review artifacts.
- **Settings & Team (`#/settings`)** — Org profile, linked authentication providers & password reset, server environment readiness flags (boolean only—never secrets), RBAC roles, compliance incidents log, and safe workspace JSON export.

---

## Supported Official Platforms

| Platform | Integration Scope | Built-in Guardrails |
| --- | --- | --- |
| **Instagram** | Meta Graph OAuth & Webhooks | 24h DM window, single 7-day Private Reply (`INV-2`), HMAC-SHA256 (`INV-6`) |
| **Facebook** | Meta Pages OAuth & Webhooks | Non-cross-Page Private Reply check (`INV-2`), raw-body HMAC (`INV-6`) |
| **YouTube** | Google OAuth & Data API v3 | 10,000/day PT-day quota pool, 50u replies, isolated 100/day buckets (`INV-5`) |
| **TikTok** | Direct Post OAuth | Watermark rejection (`INV-3`), pre-audit `SELF_ONLY` lock (`INV-4`) |
| **LinkedIn** | Community Management API | OAuth 2.0 server-side vault (`INV-0.2`), audited dispatch (`INV-9`) |
| **X (Twitter)** | API v2 (OAuth 2.0 PKCE) | OAuth 2.0 server-side vault (`INV-0.2`), audited dispatch (`INV-9`) |

---

## Authentication Setup (Firebase Auth)

Clearline uses **Firebase Authentication** with an email verification gate that matches `firestore.rules` (`isVerified()` requires `request.auth.token.email_verified == true` for tenant access).

- **Google OAuth**: Works out of the box when provisioned via `firebase-applet-config.json` (`email_verified` is set automatically).
- **Email/Password, GitHub OAuth & Microsoft OAuth**: Enable them in **Firebase Console → Authentication → Sign-in method**. If a provider is not enabled yet, the sign-in modal displays an actionable error message.
- **Authorized Domains**: Add your deployment domains under **Firebase Console → Authentication → Settings → Authorized domains**.
- **Password Reset & Linked Providers**: Available both in the Sign-In modal and under **Settings → Account & Sign-In Methods**.

---

## Compliance Invariants (`INV-0.1–10`)

Every build and CI run verifies all 12 invariants via `server/scanner.ts`:

1. **INV-0.1** — Zero engagement automation, bots, vote/like tools, or proxy pools.
2. **INV-0.2** — AES-256-GCM encrypted token vault only (separate ciphertext, nonce, auth tag, keyVersion; no passwords or cookies).
3. **INV-0.3** — Software-only Stripe billing metadata (no selling likes, followers, views, or engagement packages).
4. **INV-1** — Every `outboundActions` document stores a non-null `triggerEventId`.
5. **INV-2** — Meta 24h standard DM window, single 7-day Private Reply, non-cross-Page guard.
6. **INV-3 / INV-4** — TikTok no-watermark rejection and pre-audit `SELF_ONLY` lock.
7. **INV-5** — YouTube 10,000/day `America/Los_Angeles` quota pool + isolated 100/day search & `videos.insert` buckets.
8. **INV-6** — Raw-body HMAC-SHA256 webhook verification with `crypto.timingSafeEqual` prior to JSON parsing.
9. **INV-7** — Multi-tenant isolation and global deny-by-default `firestore.rules`.
10. **INV-8** — Zero privileged server secrets referenced in browser `src/`.
11. **INV-9** — All outbound platform calls routed through the audited spine (no direct browser calls to platform API hosts).
12. **INV-10** — Terminal `sent` dispatch state locked against mutation; rate limiting and spike guards enforced.

---

## Architecture & Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide React
- **Backend**: Express 4 (`server.ts`, bundled to `server.js` for production), Zod 4
- **Database & Auth**: Firebase Firestore (with Eight-Pillar `firestore.rules`) & Firebase Auth
- **AI Moderation (Optional)**: Server-side `@google/genai` (Gemini) as Step 4 of the 5-stage content filter chain
- **Compliance & Legal Pages**: Public HTTP 200 `/privacy` and `/data-deletion` routes built into Express

---

## Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and fill in the server-side secrets you need. **Never commit `.env` and never add a `VITE_` prefix to private secrets.**

```bash
cp .env.example .env
```

Generate a 32-byte base64 key for `TOKEN_VAULT_KEY`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

See `.env.example` for optional credentials covering:
- `APP_URL`, `PORT`
- `GEMINI_API_KEY` (optional Step 4 moderation)
- `TOKEN_VAULT_KEY` (AES-256-GCM vault key)
- Meta (`META_APP_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_REDIRECT_URI`)
- Google / YouTube (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `YOUTUBE_API_KEY`)
- TikTok (`TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI`)
- LinkedIn (`LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `LINKEDIN_REDIRECT_URI`)
- X (`X_CLIENT_ID`, `X_CLIENT_SECRET`, `X_REDIRECT_URI`)
- Stripe (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`)

When external platform keys are omitted, Clearline automatically operates in safe sandbox mode with ephemeral session keys while clearly reporting readiness booleans under **Settings → Server Environment Readiness**.

### 3. Run in development

```bash
npm run dev
```

The server starts on `http://localhost:3000` with Vite middleware mounted.

### 4. Build & run in production

```bash
npm run build
npm start
```

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite dev server (`tsx server.ts`) on port 3000 |
| `npm run build` | Build frontend (`dist/`) and bundle server (`server.js`) |
| `npm start` | Start production Express server (`node server.js`) |
| `npm run lint` | TypeScript typecheck (`tsc --noEmit`) |
| `npm run lint:rules` | Lint `firestore.rules` with `@firebase/eslint-plugin-security-rules` |
| `npm test` | Run sandbox unit & 12/12 static invariant compliance suite |
| `npm run test:api` | Run live API integration suite against `http://localhost:3000` |
| `npm run test:proofing` | Run full SMM, CRM, HRM & 4-scenario demo proofing suite |
| `npm run clean` | Remove `dist/` and `server.js` |

---

## Key Server Routes

| Method & Path | Purpose |
| --- | --- |
| `GET /api/health` | Runtime status, PT-day date, and boolean env readiness flags |
| `GET /privacy`, `GET /data-deletion` | Public HTTP 200 compliance policy pages for App Review |
| `GET /api/webhooks/meta`, `POST /api/webhooks/meta` | Meta webhook verification & raw-body HMAC-SHA256 ingestion |
| `POST /api/webhooks/sign-test` | Sandbox webhook signature generator/verifier |
| `GET /api/oauth/providers` | Configured OAuth provider availability (no secrets returned) |
| `POST /api/oauth/authorize-url` | Generates server-side OAuth authorization URLs |
| `GET /api/oauth/callback/:provider` | Safe, HTML-escaped OAuth 2.0 redirect handler (`no-store`, never echoes raw codes) |
| `POST /api/explorer/youtube-channels` | Server-proxied YouTube Data API v3 lookup |
| `POST /api/vault/encrypt`, `POST /api/vault/decrypt` | AES-256-GCM token encryption/decryption endpoints |
| `POST /api/filter/evaluate` | 5-stage content moderation pipeline (optional Gemini Step 4) |
| `POST /api/guards/window`, `/quota`, `/tiktok` | Meta window, YouTube PT-day quota, and TikTok compliance guards |
| `POST /api/rules/match` | Deterministic normalized keyword rule matcher |
| `POST /api/automations/execute` | Full compliance-gated automation pipeline executor |
| `POST /api/decision-tree/check` | Live §11.2 refusal boundary evaluator |
| `POST /api/billing/scan` | Scans billing strings for `INV-0.3` violations |
| `GET /api/invariants/scan` | Runs the 12-check static repository invariant scanner |
| `POST /api/demo/run-seven-step` | Executes the §14.4 seven-step verification flow across all 6 platforms with scenario controls |
| `POST /api/leads/demo-request` | Records landing page walkthrough requests |
| `GET /api/artifacts/:key` | Serves downloadable App Review & blueprint artifacts |

---

## Project Structure

```text
├── src/
│   ├── App.tsx                  # Hash router, auth gate, Firestore listeners, workspace shell
│   ├── components/              # 17 feature views, AuthModal, VerifyEmailGate, ErrorBoundary
│   ├── data/billingCatalog.ts   # Software-only billing plans & add-ons (INV-0.3)
│   └── lib/                     # Firebase SDK, auth error mapper, CSV hardening, types, Firestore ops
├── server/
│   ├── compliance.ts            # Vault crypto, normalization, filter chain, guards, decision tree
│   ├── gemini.ts                # Optional server-side Gemini Step 4 moderation
│   ├── platforms.ts             # Official 6-platform OAuth registry & URL builders
│   └── scanner.ts               # 12/12 static invariant scanner
├── server.ts                    # Express entry point & Vite dev middleware
├── tests/
│   ├── sandbox.test.ts          # 21 unit & 12/12 static invariant tests
│   ├── api-integration.test.ts  # 14 live HTTP API integration tests
│   └── proofing-e2e.test.ts     # 12 SMM, CRM, HRM & 4-scenario demo proofing tests (47/47 total)
├── docs/                        # Refusal rules & App Review screencast scripts
├── firestore.rules              # Production deny-by-default multi-tenant Firestore rules
├── .github/workflows/           # CI workflow verifying invariants, types, rules, tests & build
└── .env.example                 # Safe environment variable template
```

---

## License

Private / Proprietary — © 2026 Clearline.
