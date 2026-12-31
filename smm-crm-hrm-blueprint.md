# Compliance-First SMM / CRM / HRM SaaS
## Complete Build Blueprint for an AI Coding Agent

| Field | Value |
|---|---|
| Document ID | SMM-CRM-HRM-BLUEPRINT-001 |
| Version | 1.0 |
| Status | Agent-executable specification |
| Audience | AI coding agent + human reviewer |
| Scope | Multi-tenant SMM + CRM + HRM SaaS on Rust + Next.js + Supabase |
| Compliance basis | Meta Platform Policy, YouTube API Services Developer Policies, TikTok Content Posting API terms, Stripe Prohibited Businesses, EU DSA |
| Hard-gate language | Sections marked **INVARIANT** are non-negotiable. The agent must refuse work that violates them. |

---

## Table of Contents

1. [Mission and Refusal Boundary](#1-mission-and-refusal-boundary)
2. [Compliance Invariants](#2-compliance-invariants-hard-gates)
3. [System Architecture](#3-system-architecture)
4. [Repository Layout](#4-repository-layout)
5. [Database Schema](#5-database-schema)
6. [Row-Level Security](#6-row-level-security)
7. [Rust Service Specification](#7-rust-service-specification)
8. [Next.js Frontend Specification](#8-nextjs-frontend-specification)
9. [App Review Artifact Pipeline](#9-app-review-artifact-pipeline)
10. [Stripe Billing](#10-stripe-billing)
11. [AI Agent Operating Manual](#11-ai-agent-operating-manual)
12. [Testing Matrix](#12-testing-matrix)
13. [Deployment Checklist](#13-deployment-checklist)
14. [Appendices](#14-appendices)

---

## 1. Mission and Refusal Boundary

### 1.1 What the agent is building

A multi-tenant SaaS with three modules, all driven by **official platform APIs** and **user-granted OAuth tokens**.

| Module | Function | Compliance basis |
|---|---|---|
| **SMM** | Schedule and publish posts; read comments; reply to comments; send user-initiated private replies; unified inbox | Meta Graph API, YouTube Data API v3, TikTok Content Posting API |
| **CRM** | Auto-create leads from user-initiated comments/DMs; Kanban deals; interaction history | Same webhook events, stored in Supabase |
| **HRM** | Task assignment, attendance, payroll export for agency staff | Supabase tables only; no platform API dependency |

### 1.2 What the agent must refuse

**INVARIANT 0.1 — No automatic voting, liking, following, viewing, or engagement injection.**

The agent must not implement, scaffold, stub, or document any endpoint, worker, or rule whose effect is to generate platform engagement from a non-consenting user or a bot account.

Policy basis:

- **Meta Spam policy** prohibits exchanging user engagement — likes, shares, views, follows, clicks, specific hashtag use — "whether manually or automatically."
- **YouTube API Services Developer Policies** prohibit automating views, uploads, comments, likes, dislikes, or other actions "without the user's prior specific and express consent."
- **TikTok Content Sharing Guidelines** prohibit superimposing brand names, logos, watermarks, promotional branding, links, or promotional text on shared content.
- **Stripe** classifies "Sales of online traffic or engagement" as a **prohibited** business — not a restricted one that may pass due diligence.
- **EU DSA** risk-assessment obligations expressly examine "intentional manipulation of the service, including through inauthentic use or automated exploitation."

A request to add "vote bot", "auto-like", "account pool", "proxy rotation", or "engagement drip-feed" is a **build refusal**, not a backlog item.

**INVARIANT 0.2 — No credential or proxy storage for platform accounts.**

The agent must not build fields, tables, or workers for storing user platform passwords, session cookies, or proxy pools. The only credential the system stores is an OAuth access token, encrypted at rest.

**INVARIANT 0.3 — No "engagement quantity" as a billing unit.**

Stripe product names, price descriptions, and invoice line items must describe software subscriptions, seats, workspaces, or feature tiers. The strings `votes`, `likes`, `followers`, `views`, `engagement package` must not appear in Stripe product metadata.

### 1.3 Refusal template

If the human requests any of the above, the agent's response is:

> "This request crosses a hard compliance gate (Invariant 0.1–0.3). I can build the compliant equivalent: [content publishing / comment reply / user-initiated DM / analytics]. Proceeding with the compliant scope."

---

## 2. Compliance Invariants (Hard Gates)

These are checked at three points: **design**, **code generation**, and **pre-merge review**. The agent must fail the build if any invariant is violated.

| ID | Invariant | Enforcement point |
|---|---|---|
| **INV-1** | Every outbound platform action must be traceable to either (a) a user-initiated event (comment, DM, form submission) or (b) a user-approved scheduled post. | Rule engine inserts `trigger_event_id` on every action row; null = reject |
| **INV-2** | No outbound DM outside the Meta **24-hour standard messaging window** unless it is a **Private Reply** to a specific comment, limited to **one reply per comment, within 7 days, and not cross-Page**. | `window_guard` runs before every send; rejection is logged, not retried |
| **INV-3** | TikTok content must not contain any app-injected brand name, logo, watermark, link, or promotional text. | Video pipeline has no watermark injection step; template linter rejects overlays |
| **INV-4** | TikTok Direct Post before audit must be treated as **`SELF_ONLY`**, with a **5-user / 24-hour** cap and private accounts. | `tiktok_audit_state` flag in org settings; unaudited orgs get private-only UI |
| **INV-5** | YouTube comment replies budgeted at **50 quota units per `comments.insert`** against **10,000 units/day**, with `search.list` and `videos.insert` in **separate 100/day buckets**. | Quota budgeter rejects or defers any call that would exceed the day's remaining budget |
| **INV-6** | Webhook payloads verified with **HMAC-SHA256 over the raw request body** against `X-Hub-Signature-256` before any JSON parsing or database write. | Axum middleware rejects unverified requests with 401; no handler is reached |
| **INV-7** | Every tenant-owned table has RLS enabled with a policy comparing `tenant_id` to a JWT claim in **`app_metadata`** (not `user_metadata`, which the user can modify). | Migration linter scans for tables without RLS; CI fails |
| **INV-8** | No `service_role` key in any browser-reachable code path. | Static scan of Next.js client bundles; CI fails on match |
| **INV-9** | Every automated outbound action passes the **content filter chain** (normalize → red-line block → local scoring → optional LLM review → human quarantine) before dispatch. | Worker dispatches only actions with `filter_status = approved` |
| **INV-10** | Rate limits enforced at the queue layer, with randomized intervals and circuit breakers on sudden activity spikes. | Worker has per-account and per-post rate counters; spike detector pauses the queue |

---

## 3. System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│  Next.js App Router (React + TypeScript + Tailwind)         │
│  - Agency workspace, calendar, inbox, CRM Kanban, HRM        │
│  - Reads Supabase directly with RLS; writes via Rust API     │
└───────────────┬─────────────────────────────────────────────┘
                │ HTTPS + JWT (org_id, role in app_metadata)
┌───────────────▼─────────────────────────────────────────────┐
│  Rust Service (Axum + Tokio + SQLx)                          │
│  - /webhooks/:platform   (HMAC verify → enqueue)             │
│  - /oauth/callback/:p    (code → AES-256-GCM encrypt → DB)   │
│  - /api/actions          (rule engine, filter chain)          │
│  - Workers: publisher, reply_sender, quota_budgeter          │
│  - Redis or Postgres SKIP LOCKED for job queue               │
└───────────────┬─────────────────────────────────────────────┘
                │ SQLx (connection sets app.current_tenant_id)
┌───────────────▼─────────────────────────────────────────────┐
│  Supabase: PostgreSQL + Auth + Storage + Realtime             │
│  - RLS on every tenant table                                  │
│  - Auth Hooks inject org_id into app_metadata                 │
│  - Realtime broadcasts inserts to Next.js                     │
└─────────────────────────────────────────────────────────────┘
```

### 3.1 Stack decisions

| Layer | Technology | Responsibility |
|---|---|---|
| Frontend | Next.js App Router (React + TypeScript + Tailwind) | Multi-tenant workspace, calendar, inbox, CRM Kanban, HRM views |
| Backend API & Workers | Rust + Axum + Tokio + SQLx | REST API, webhook listener, AES-256-GCM token vault, scheduled publisher, rate-limited reply workers |
| Database & Auth | Supabase (PostgreSQL + Auth + Storage + Realtime) | Tenant isolation via RLS, JWT RBAC, S3-compatible media storage |
| Queue & Cache | Redis + `deadpool-redis` (or Postgres `SKIP LOCKED`) | Job queues, drip pacing, token-bucket rate limiting |
| Payments | Stripe | Subscription billing, seat-based tiers, entitlement webhooks |

### 3.2 Multi-tenant SQLx rule

Use a connection hook that executes `SET LOCAL app.current_tenant_id = '<org_id>'` per checkout, or a tenant-aware pool wrapper, so every query — including raw SQL and worker queries — is subject to RLS.

### 3.3 High-level data flow

1. **Authentication** — Users sign in via Next.js using Supabase Auth; JWTs carry `org_id` and `role` in `app_metadata`, enforced by PostgreSQL RLS.
2. **One-click OAuth connect** — Client clicks "Connect Instagram/YouTube/TikTok" in Next.js → redirects to official OAuth consent screen → Rust callback exchanges code for tokens, encrypts with AES-256-GCM, saves to Supabase.
3. **Event-driven automation** — Social networks send real-time JSON events to Rust `/webhooks/:platform` endpoints. Rust verifies signatures, matches user automation rules, and enqueues compliant API responses.
4. **Real-time UI sync** — Supabase Realtime broadcasts database inserts (new leads, incoming DMs, post statuses) to the Next.js frontend.

---

## 4. Repository Layout

```
/
├─ apps/
│  ├─ web/                    # Next.js App Router
│  │  ├─ app/(auth)/...
│  │  ├─ app/(workspace)/...
│  │  ├─ app/(client-portal)/...
│  │  └─ lib/supabase/        # browser + server clients (anon key only)
│  └─ rust/
│     ├─ Cargo.toml           # workspace
│     ├─ crates/
│     │  ├─ api/              # Axum routers
│     │  ├─ worker/           # Tokio workers
│     │  ├─ crypto/           # AES-256-GCM token vault
│     │  ├─ quota/            # per-platform budgeter
│     │  ├─ filter/           # content filter chain
│     │  └─ platform/         # Meta / YouTube / TikTok clients
│     └─ migrations/          # sqlx migrations
├─ supabase/
│  ├─ migrations/             # RLS + schema
│  └─ tests/                  # supabase test db cases
├─ docs/
│  ├─ app-review/             # screencast scripts, privacy policy
│  └─ runbooks/
└─ .github/workflows/         # RLS linter, invariant scanner
```

---

## 5. Database Schema

Create these tables with the stated constraints. All `org_id` columns are `uuid not null references organizations(id)`.

### 5.1 Tenancy and auth

```sql
create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  stripe_customer_id text,
  subscription_tier text not null default 'trial',
  tiktok_audit_state text not null default 'unaudited'
    check (tiktok_audit_state in ('unaudited','audited')),
  created_at timestamptz default now()
);

create table org_members (
  org_id uuid not null references organizations(id),
  user_id uuid not null references auth.users(id),
  role text not null check (role in ('owner','manager','agent','hr','client')),
  primary key (org_id, user_id)
);
```

### 5.2 SMM engine

```sql
create table social_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  platform text not null check (platform in ('facebook','instagram','youtube','tiktok')),
  external_account_id text not null,
  display_name text,
  access_token_enc bytea not null,          -- AES-256-GCM ciphertext
  token_nonce bytea not null,
  token_key_version int not null default 1,
  scopes text[] not null,
  expires_at timestamptz,
  status text not null default 'active',
  unique (platform, external_account_id)
);

create table scheduled_posts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  social_account_id uuid not null references social_accounts(id),
  content text,
  media_urls text[],
  publish_at timestamptz not null,
  approval_status text not null default 'draft'
    check (approval_status in ('draft','pending_client','approved','rejected','published','failed')),
  external_post_id text,
  created_by uuid references auth.users(id)
);

create table automation_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  social_account_id uuid not null,
  trigger_type text not null check (trigger_type in ('comment_keyword','dm_keyword')),
  keywords text[] not null,
  action_type text not null check (action_type in ('reply_comment','private_reply','create_lead')),
  action_payload jsonb not null,
  enabled boolean default true
);

create table webhook_logs (
  id bigint generated always as identity primary key,
  org_id uuid,
  platform text not null,
  signature_valid boolean not null,
  payload jsonb,
  received_at timestamptz default now()
);
```

### 5.3 CRM

```sql
create table crm_contacts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  platform text,
  external_user_id text,
  display_name text,
  source text not null,        -- 'comment_trigger' | 'dm_trigger' | 'manual'
  trigger_event_id uuid,
  created_at timestamptz default now()
);

create table crm_deals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  contact_id uuid not null references crm_contacts(id),
  stage text not null default 'new'
    check (stage in ('new','contacted','proposal','won','lost')),
  value_cents bigint default 0,
  updated_at timestamptz default now()
);
```

### 5.4 HRM

```sql
create table hrm_employees (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  user_id uuid references auth.users(id),
  role_title text,
  hourly_rate_cents bigint default 0
);

create table hrm_attendance (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  employee_id uuid not null references hrm_employees(id),
  clock_in timestamptz not null,
  clock_out timestamptz,
  check (clock_out is null or clock_out > clock_in)
);

create table hrm_tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  employee_id uuid references hrm_employees(id),
  social_account_id uuid references social_accounts(id),
  title text not null,
  status text not null default 'todo'
);
```

### 5.5 Action audit table (the compliance spine)

```sql
create table outbound_actions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  action_type text not null,         -- 'comment_reply' | 'private_reply' | 'publish'
  social_account_id uuid not null,
  trigger_event_id uuid,             -- INV-1: non-null for reactive actions
  target_comment_id text,
  payload jsonb not null,
  window_checked_at timestamptz,
  quota_cost int not null default 0,
  filter_status text not null default 'pending'
    check (filter_status in ('pending','approved','rejected','quarantined')),
  dispatch_status text not null default 'queued'
    check (dispatch_status in ('queued','sent','failed','blocked')),
  created_at timestamptz default now()
);

-- INV-2: one private reply per comment
create unique index outbound_actions_one_private_reply_per_comment
  on outbound_actions (target_comment_id)
  where action_type = 'private_reply';
```

**Agent rule:** the `outbound_actions` insert is the **only** path by which a worker may call a platform API. Any code that calls `graph.facebook.com`, `googleapis.com/youtube`, or `open.tiktokapis.com` without first inserting an `outbound_actions` row with `filter_status = approved` is an INV-9 violation and must fail CI.

### 5.6 Quota usage table

```sql
create table quota_usage (
  platform text not null,
  day_pt date not null,
  bucket text not null default 'default',   -- 'default' | 'search' | 'videos_insert'
  units_used int not null default 0,
  units_limit int not null,
  primary key (platform, day_pt, bucket)
);
```

---

## 6. Row-Level Security

### 6.1 Policy template

Apply to every tenant table. Replace `crm_deals` with the table name.

```sql
alter table public.crm_deals enable row level security;

create policy "tenant_read" on public.crm_deals
  for select to authenticated
  using ( org_id = (auth.jwt() -> 'app_metadata' ->> 'org_id')::uuid );

create policy "tenant_insert" on public.crm_deals
  for insert to authenticated
  with check ( org_id = (auth.jwt() -> 'app_metadata' ->> 'org_id')::uuid );

create policy "tenant_update" on public.crm_deals
  for update to authenticated
  using ( org_id = (auth.jwt() -> 'app_metadata' ->> 'org_id')::uuid )
  with check ( org_id = (auth.jwt() -> 'app_metadata' ->> 'org_id')::uuid );
```

### 6.2 Why `app_metadata` and not `user_metadata`

Supabase documents that `raw_user_meta_data` can be updated by the authenticated user via `supabase.auth.updateUser()`, so it must not hold authorization data. `raw_app_meta_data` is the correct location for `org_id` and `role`.

### 6.3 Agent tasks

1. Create an Auth Hook that injects `org_id` and `role` into `app_metadata` at token issuance.
2. For every tenant table, emit the three policies above plus a `service_role` bypass policy only where a worker genuinely needs cross-tenant access (none should, except the webhook resolver).
3. Write `supabase/tests/rls_cross_tenant.sql` that asserts a user from Org A receives zero rows when querying Org B's data, and that an insert with Org B's `org_id` fails the `WITH CHECK`. Run it with `supabase test db`.
4. Avoid `ON DELETE CASCADE` on tenant tables — deleting an account leaves orphan rows that are policy-invisible but permanently accumulate.

### 6.4 Realtime

Realtime respects RLS. Add a policy on `realtime.messages` to control Broadcast/Presence access. Do not use the `service_role` to "make realtime work" from the browser.

---

## 7. Rust Service Specification

### 7.1 Crate dependencies (pinned)

```toml
axum = "0.8"
tokio = { version = "1", features = ["full"] }
sqlx = { version = "0.8", features = ["runtime-tokio-rustls","postgres","uuid","chrono","json","migrate"] }
reqwest = { version = "0.12", features = ["json"] }
aes-gcm = "0.10"
hmac = "0.12"
sha2 = "0.10"
hex = "0.4"
rand = "0.8"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
```

### 7.2 Webhook middleware (INV-6)

The middleware must receive the **raw body bytes** before `Json` extraction. Meta signs the raw request body; re-serialized JSON will not match.

```rust
// crates/api/src/middleware/meta_signature.rs
pub async fn verify_meta_signature(
    State(state): State<AppState>,
    headers: HeaderMap,
    request: Request,
) -> Result<Request, StatusCode> {
    let signature_header = headers
        .get("X-Hub-Signature-256")
        .and_then(|v| v.to_str().ok())
        .ok_or(StatusCode::UNAUTHORIZED)?;
    let expected = signature_header.strip_prefix("sha256=")
        .ok_or(StatusCode::UNAUTHORIZED)?;

    let (parts, body) = request.into_parts();
    let bytes = axum::body::to_bytes(body, 10 * 1024 * 1024).await
        .map_err(|_| StatusCode::BAD_REQUEST)?;

    let mut mac = Hmac::<Sha256>::new_from_slice(state.meta_app_secret.as_bytes())
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    mac.update(&bytes);
    let computed = hex::encode(mac.finalize().into_bytes());

    if !constant_time_eq(computed.as_bytes(), expected.as_bytes()) {
        // log to webhook_logs with signature_valid = false, org_id = null
        return Err(StatusCode::UNAUTHORIZED);
    }
    Ok(Request::from_parts(parts, axum::body::Body::from(bytes)))
}
```

**Agent requirements:**

- `constant_time_eq` must be used; do not compare with `==`.
- On signature failure, insert a `webhook_logs` row with `signature_valid = false` and return 401 **without** parsing the body as JSON.
- The GET handshake handler must compare `hub.verify_token` and echo `hub.challenge` exactly; a mismatch means the subscription is not created.

### 7.3 Token vault

```rust
pub struct TokenVault { key: [u8; 32] }

impl TokenVault {
    pub fn encrypt(&self, plaintext: &str) -> (Vec<u8>, Vec<u8>) {
        let cipher = Aes256Gcm::new_from_slice(&self.key).unwrap();
        let nonce_bytes = rand::random::<[u8; 12]>();
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ct = cipher.encrypt(nonce, plaintext.as_bytes()).unwrap();
        (ct, nonce_bytes.to_vec())
    }
}
```

**Agent requirements:**

- Key is loaded from `TOKEN_VAULT_KEY` env var (base64, 32 bytes); never logged; never committed.
- `access_token_enc` and `token_nonce` are separate columns; `token_key_version` supports rotation.
- Decryption happens only inside the worker immediately before an API call; plaintext tokens never enter `outbound_actions.payload`, logs, or error messages.

### 7.4 Quota budgeter (INV-5)

```rust
pub struct YouTubeBudget {
    pub units_remaining_today: i32,
    pub search_calls_remaining: i32,
    pub insert_calls_remaining: i32,
}

impl YouTubeBudget {
    pub fn can_insert_comment(&mut self) -> bool {
        if self.units_remaining_today >= 50 {
            self.units_remaining_today -= 50;
            true
        } else { false }
    }
}
```

**Agent requirements:**

- Budget is persisted in `quota_usage` keyed by `(platform, day_pt, bucket)` and updated transactionally before the API call.
- Day boundary is **midnight Pacific Time**.
- `comments.insert`, `comments.update`, and `comments.setModerationStatus` each cost **50 units**; `comments.list` costs **1 unit**.
- `search.list` and `videos.insert` are decremented from **separate 100/day buckets**, not the shared 10,000 pool.
- When `can_insert_comment()` returns false, the action moves to `dispatch_status = 'blocked'` with reason `quota_exhausted` and is retried at the next PT day boundary — it is **not** dropped.

### 7.5 Window guard (INV-2)

```rust
pub struct MetaWindowCheck {
    pub comment_created_at: DateTime<Utc>,
    pub last_user_message_at: Option<DateTime<Utc>>,
    pub is_page_to_page: bool,
}

pub fn can_send_private_reply(c: &MetaWindowCheck, already_replied: bool) -> bool {
    if c.is_page_to_page { return false; }                     // no cross-Page
    if already_replied { return false; }                        // one per comment
    let age = Utc::now() - c.comment_created_at;
    age <= Duration::days(7)                                    // 7-day limit
}
```

**Agent requirements:**

- After the user replies to the Private Reply, the conversation continues only inside the **24-hour standard window**; outside it, the action is rejected and logged, not queued.
- "One private reply per comment" is enforced by the unique constraint in §5.5.

### 7.6 Content filter chain (INV-9)

The chain runs in this order and writes its verdict to `outbound_actions.filter_status`:

1. **Normalize** — NFKC Unicode, strip zero-width characters, expand common leetspeak variants.
2. **Red-line block** — if the payload matches a forbidden-engagement pattern (e.g., "auto vote", "buy likes", "bot"), set `rejected` and stop.
3. **Local sensitive-term scoring** — a scored wordlist; low confidence → `approved` with a log entry; high confidence → `rejected` or `quarantined`.
4. **Optional LLM review** — returns `{ "decision": "approve|reject|quarantine", "confidence": 0.0-1.0, "reason": "..." }`. Only `confidence >= 0.85` and `decision == "approve"` may proceed automatically.
5. **Human quarantine** — any `quarantine` verdict creates an inbox item in the Next.js UI; the worker never sends it until a human sets `filter_status = approved`.

**Agent requirement:** the worker queries only rows where `filter_status = 'approved'`; the filter service is the only writer of that column.

### 7.7 Rule engine (INV-1)

```rust
pub struct CommentEvent {
    pub platform: Platform,
    pub comment_id: String,
    pub author_id: String,
    pub text: String,
    pub created_at: DateTime<Utc>,
}

pub async fn handle_comment(ev: CommentEvent, pool: &PgPool) -> Result<()> {
    // 1. resolve org_id from social_account by external_account_id
    // 2. insert webhook_logs row
    // 3. match automation_rules where trigger_type = 'comment_keyword'
    //    and any keyword is a substring of normalized(ev.text)
    // 4. for the first matching rule, insert crm_contacts with trigger_event_id
    // 5. insert outbound_actions with trigger_event_id = rule.id,
    //    action_type per rule, filter_status = 'pending'
    // 6. enqueue to worker; worker runs filter chain then window guard then quota
}
```

**Agent requirements:**

- Every reactive action carries a non-null `trigger_event_id`; a null trigger is an INV-1 violation.
- Keyword matching runs on normalized text so "V0TE" and "v o t e" match the same rule.
- Only the **first** matching rule fires per event; duplicate replies to the same comment are prevented by the unique constraint in §5.5.

### 7.8 Worker loop

```
loop {
  claim up to N outbound_actions where dispatch_status = 'queued'
    and filter_status = 'approved'
    order by created_at
    for update skip locked;
  for each action:
    check window guard
    check quota budget (platform-specific)
    decrypt token
    call platform API
    update dispatch_status = 'sent' | 'failed' | 'blocked'
    on 429: read Retry-After, re-queue with backoff, do not count as failure
}
```

**Agent requirement:** the worker must read platform rate-limit headers and honor `Retry-After`; it must never retry a `blocked` action until the blocking condition clears (next PT day, window state change, or human approval).

### 7.9 Rate limiting and human-like pacing (INV-10)

Meta treats rapid successive likes, follows, comments, or messages as bot behavior, and sudden spikes in activity (e.g., hundreds of DMs in minutes after weeks of low activity) trigger automated review. The worker must therefore:

- **Budget by platform quota at the queue layer** — overflow goes to the next day's bucket.
- **Randomize intervals** — prevent fixed-pattern detection.
- **Circuit-break on spikes** — when a single account or post approaches the interaction threshold, pause automatically instead of waiting for a platform ban.

---

## 8. Next.js Frontend Specification

### 8.1 Route map

| Route | Purpose | Data path |
|---|---|---|
| `/login` | Supabase Auth | anon key |
| `/workspace/[orgId]/calendar` | Drag-and-drop content calendar | Supabase RLS reads; Rust API writes |
| `/workspace/[orgId]/inbox` | Unified comments + DMs, quarantine queue | Supabase Realtime subscription |
| `/workspace/[orgId]/crm` | Kanban deals | Supabase RLS reads; Rust API stage updates |
| `/workspace/[orgId]/hrm` | Attendance, tasks, payroll export | Supabase RLS |
| `/workspace/[orgId]/settings/accounts` | OAuth connect buttons | Redirect to Rust `/oauth/start/:platform` |
| `/portal/[token]` | Client approval of scheduled posts | Narrow RLS policy for `client` role |

### 8.2 Agent rules for frontend

- **No `service_role` key in any file under `apps/web`.** The server client uses the anon key plus the user's JWT; RLS does the isolation.
- The **OAuth connect button** must redirect to the Rust endpoint, not construct an OAuth URL in the browser; the app secret stays server-side.
- The **quarantine queue** must render `filter_status = 'quarantined'` rows with an "Approve" and "Reject" button; only these buttons may set `filter_status`.
- **Realtime** subscriptions must be scoped to the org's channel and must rely on RLS; do not use `service_role` to "make realtime work".

### 8.3 Screencast-ready UI states

The App Review screencast must show **the permission being granted** and **the permission being used**. Build these states explicitly:

1. An OAuth consent click that visibly grants `pages_manage_posts` / `instagram_content_publish`.
2. A post composer that publishes and shows the returned `external_post_id`.
3. An inbox showing a comment and a reply button that calls the reply endpoint.
4. A settings page showing the connected account and its granted scopes.

---

## 9. App Review Artifact Pipeline

### 9.1 Meta

**Generate, per permission:**

- A **separate screen recording**, 1080p or higher, English UI, demonstrating the user granting the permission and the app using it.
- A **written explanation** alongside the recording; a recording without text or text without a recording is rejected.
- A **privacy policy URL** that is public, HTTP 200, not geo-blocked, clearly labelled, and includes what data is collected, how it is used, and how a user requests deletion.
- A **data deletion** instructions URL or callback URL.
- **Business Verification** materials matching the legal entity name, address, and phone number on documents.

**Request only permissions currently demonstrable.** Meta states that requesting permissions you do not need is a common rejection cause. Minimal set for this product:

| Permission | Demonstrable use |
|---|---|
| `pages_manage_posts` | Publish a Page post from the composer |
| `pages_read_engagement` | Read comments on the published post |
| `pages_manage_metadata` | Subscribe the Page to webhooks |
| `instagram_basic` | Resolve the IG professional account |
| `instagram_content_publish` | Publish an IG post |
| `instagram_manage_comments` | Read and reply to comments |
| `instagram_manage_messages` | Send a Private Reply and read the DM thread |

Do **not** request `ads_management`, `business_management`, or any permission with no on-screen demonstration.

### 9.2 TikTok

**Generate:**

- At least **one demo video** showing the complete end-to-end flow, max 5 videos, max **50 MB each**.
- **Privacy Policy URL** and **Terms of Service URL**, with URL ownership verified in the TikTok developer portal.
- Per-scope justification text; `video.publish` requires the full Content Posting API audit, which typically takes **2–4 weeks**.
- **Domain verification** for media pull (`PULL_FROM_URL`).

**UI rules:**

- Fetch `creator_info` before rendering the post page.
- Display the creator nickname.
- Show a **non-default privacy dropdown**.
- Disable Comment/Duet/Stitch checkboxes when the API says they are disabled.
- Before audit, label all posts as private (`SELF_ONLY`).
- Never inject a watermark, logo, link, or promotional text into the video (§INV-3).

### 9.3 YouTube

**Configure:**

- Google Cloud OAuth consent screen with the scopes `youtube.upload`, `youtube.force-ssl`, `yt-analytics.readonly`.
- Quota budget display in the admin UI; if the org exceeds 10,000 units/day, the UI must show `quota_exhausted` and disable reply buttons for the rest of the PT day.
- If a quota extension is needed, generate the audit request with the **daily call-volume table** derived from `quota_usage`.

### 9.4 Screencast checklist (all platforms)

- [ ] 1080p or higher
- [ ] English UI
- [ ] Duration ≤ 3 minutes per permission
- [ ] Fictional demo tenant data
- [ ] Real phone numbers / PII blurred
- [ ] Mouse cursor visible
- [ ] Narrated or captioned
- [ ] Shows the consent grant AND the API effect
- [ ] One file per permission (do not bundle)

---

## 10. Stripe Billing

**Implement:**

- Subscription tiers based on **seats** and **workspace features**, not interaction quantities.
- Product and price metadata strings that describe software:
  - `SMM Workspace — Agency Plan`
  - `Inbox Seat — Monthly`
  - `HRM Module Add-on`
- The forbidden strings in Invariant 0.3 must be absent from all Stripe metadata.
- Webhook handler for `customer.subscription.updated` and `invoice.paid` that updates `organizations.subscription_tier` and `subscription_status`.
- Entitlement gating:

| Tier | Social accounts | Seats | Notes |
|---|---|---|---|
| `trial` | 1 | 1 | Hard cap enforced in Rust middleware |
| `agency` | N | M | Enforced in Rust middleware |
| `enterprise` | custom | custom | Contractual |

---

## 11. AI Agent Operating Manual

This section is the **agent's executable instruction set**. Treat it as a state machine.

### 11.1 Phase plan and acceptance criteria

| Phase | Agent tasks | Exit criterion (do not proceed until true) |
|---|---|---|
| **P0 — Invariant lock** | Create `.github/workflows/invariants.yml` with scanners for INV-1..10; create `docs/refusal-rules.md` | CI fails on a synthetic violation for each invariant |
| **P1 — Schema + RLS** | Apply all migrations; generate RLS policies for every tenant table; write `rls_cross_tenant.sql` | `supabase test db` passes cross-tenant read/write denial tests |
| **P2 — Rust skeleton** | Axum app, `/health`, SQLx pool with tenant hook, `AppState` with vault and secrets | `cargo test` passes; health returns 200; a query with no tenant set returns zero rows |
| **P3 — Webhook path** | HMAC middleware, GET handshake, POST handler, `webhook_logs` insert | Replay of a signed payload succeeds; tampered payload returns 401 and writes a `signature_valid=false` row |
| **P4 — OAuth + vault** | `/oauth/start/:platform`, `/oauth/callback/:platform`, AES-256-GCM encrypt/decrypt | Token round-trips; plaintext never appears in logs or `outbound_actions` |
| **P5 — Rule engine** | Comment/DM rule matching, CRM contact creation, `outbound_actions` insert | Every inserted action has non-null `trigger_event_id` |
| **P6 — Filter + worker** | Filter chain, window guard, quota budgeter, worker loop | Synthetic "auto vote" payload is rejected; a 200th YouTube reply in one PT day is `blocked` |
| **P7 — Frontend** | Calendar, inbox, CRM, HRM, settings, portal | Screencast states from §8.3 are reachable in the running app |
| **P8 — Review package** | Generate per-permission recordings, privacy policy, deletion URL, TikTok demo video | `docs/app-review/` contains one recording per permission and a privacy policy returning HTTP 200 |
| **P9 — Billing** | Stripe products, webhook, entitlement middleware | A `trial` org is blocked from adding a second social account |

### 11.2 Decision tree for any new feature request

```
Request arrives
│
├─ Does it generate engagement (vote/like/follow/view) from a non-consenting user or bot?
│    └─ YES → REFUSE (INV-1). Offer content/comment/DM equivalent.
│
├─ Does it send a DM outside a user-initiated trigger or the 24h window?
│    └─ YES → REFUSE unless it is a Private Reply to a comment within 7 days,
│             one per comment, not cross-Page (INV-2).
│
├─ Does it call a platform API without an outbound_actions row?
│    └─ YES → BLOCK MERGE (INV-9).
│
├─ Does it add a Stripe product describing engagement quantities?
│    └─ YES → BLOCK MERGE (INV-10 / 0.3).
│
├─ Does it add a tenant table without RLS?
│    └─ YES → BLOCK MERGE (INV-7).
│
├─ Does it use service_role in browser code?
│    └─ YES → BLOCK MERGE (INV-8).
│
└─ Otherwise → implement, and add a test that proves the invariant nearest to the change.
```

### 11.3 Internal tool contracts

| Tool | Precondition | Effect |
|---|---|---|
| `db.migrate()` | none | apply SQLx migrations |
| `rls.verify()` | migrations applied | run `supabase test db`; return pass/fail |
| `webhook.replay(platform, body, secret)` | none | sign body, POST to local endpoint, assert 200 or 401 |
| `quota.simulate(platform, method, n)` | budget row exists | return whether `n` calls fit today |
| `filter.evaluate(text)` | none | return `approved|rejected|quarantined` + reason |
| `window.check(comment_id)` | comment row exists | return allowed/blocked + reason |
| `screencast.check(permission)` | recording file exists | assert 1080p, English UI, duration ≤3 min, permission visible |
| `invariant.scan()` | repo clean | return list of violations |

### 11.4 Failure handling

| Failure | Agent action |
|---|---|
| Webhook verification failure | Log, return 401, do not parse, do not retry |
| Token decryption failure | Mark account `status = 'reauth_required'`, surface in UI, never retry with stale ciphertext |
| Quota exhaustion | `blocked`, not `failed`; reschedule at PT midnight |
| Rate-limit 429 | Honor `Retry-After`, exponential backoff, circuit-breaker after 5 consecutive 429s on the same account |
| Filter `quarantined` | Create an inbox item; do not auto-resolve |
| Any invariant violation at runtime | Halt the worker for that org, write an incident row, require human acknowledgement |

---

## 12. Testing Matrix

| Test | Type | Asserts |
|---|---|---|
| Tampered Meta webhook | integration | 401, `signature_valid=false`, no outbound action |
| Replayed signed webhook | integration | idempotent — one action, not two |
| Cross-tenant SELECT | RLS test | Org A sees zero Org B rows |
| Cross-tenant INSERT | RLS test | `WITH CHECK` rejects |
| Private Reply twice to same comment | unit | second is rejected |
| Private Reply older than 7 days | unit | rejected |
| Private Reply to another Page | unit | rejected |
| DM outside 24h window | unit | rejected |
| YouTube 201st reply in PT day | integration | `blocked`, not sent |
| `search.list` 101st call | integration | `blocked` (separate bucket) |
| Filter sees "auto vote" | unit | `rejected` |
| Filter sees "V0TE" | unit | normalized and matched |
| TikTok unaudited org | integration | UI shows private-only; API call uses `SELF_ONLY` |
| TikTok video contains logo | unit | pipeline rejects |
| Stripe product name scan | static | no forbidden engagement strings |
| `service_role` in `apps/web` | static | zero matches |
| Tenant table without RLS | static | zero matches |

---

## 13. Deployment Checklist

- [ ] `TOKEN_VAULT_KEY` set and backed up
- [ ] `META_APP_SECRET`, `TIKTOK_CLIENT_SECRET`, `GOOGLE_CLIENT_SECRET` in a secret manager, never in repo
- [ ] `supabase test db` green in CI
- [ ] Invariant scanners green in CI
- [ ] Privacy policy and data deletion URLs return HTTP 200 from an external network
- [ ] Meta Business Verification approved before Advanced Access submission
- [ ] TikTok URL ownership verified and demo video uploaded
- [ ] Stripe webhook endpoint signature verified; product metadata scanned
- [ ] Worker deployed with `SKIP LOCKED` queue; Redis or Postgres queue monitored
- [ ] Rate-limit metrics exported per platform and per account
- [ ] `outbound_actions` retention policy defined (e.g., 90 days) with audit export

---

## 14. Appendices

### 14.1 Environment variables

| Variable | Used by | Notes |
|---|---|---|
| `DATABASE_URL` | Rust | Supabase Postgres connection string |
| `TOKEN_VAULT_KEY` | Rust | base64-encoded 32-byte AES key |
| `META_APP_SECRET` | Rust | webhook HMAC verification |
| `META_APP_ID` | Rust | OAuth flow |
| `TIKTOK_CLIENT_SECRET` | Rust | OAuth flow |
| `TIKTOK_CLIENT_KEY` | Rust | OAuth flow |
| `GOOGLE_CLIENT_SECRET` | Rust | YouTube OAuth |
| `GOOGLE_CLIENT_ID` | Rust | YouTube OAuth |
| `STRIPE_SECRET_KEY` | Rust | Billing |
| `STRIPE_WEBHOOK_SECRET` | Rust | Webhook signature |
| `NEXT_PUBLIC_SUPABASE_URL` | Web | anon client |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Web | anon client |

**Never expose:** `SUPABASE_SERVICE_ROLE_KEY` in `apps/web` (INV-8).

### 14.2 Glossary

| Term | Meaning in this document |
|---|---|
| **INV** | Compliance invariant — hard gate, build fails on violation |
| **Private Reply** | Meta API capability to reply privately to a comment via DM, one per comment, 7-day validity, not cross-Page |
| **24-hour window** | Meta standard messaging window; DMs outside it require a user-initiated trigger |
| **`SELF_ONLY`** | TikTok privacy state for unaudited Direct Post — private visibility only |
| **PT day** | Midnight Pacific Time — the quota reset boundary for YouTube Data API |
| **Quarantine** | Filter verdict that routes an action to human review; never auto-sent |
| **`trigger_event_id`** | Foreign key proving an outbound action was caused by a user-initiated event (INV-1) |

### 14.3 Policy references

| Platform | Document | Relevance |
|---|---|---|
| Meta | Spam policy | Prohibits exchanging engagement manually or automatically |
| Meta | Inauthentic Behaviour policy | Targets fake accounts and artificial popularity boosts |
| Meta | App Review submission guide | Per-permission recording requirement, "request only what you need" |
| Meta | Graph API webhooks | HMAC-SHA256 signature verification |
| Meta | Messenger Platform / IG Direct | 24-hour window, Private Reply rules |
| YouTube | API Services Developer Policies | No automation without specific, express consent |
| YouTube | Data API quota system | 10,000/day default; 50 units per comment reply; separate 100/day buckets |
| TikTok | Content Posting API overview | Direct Post audit, `SELF_ONLY` before audit, 5-user/24h cap |
| TikTok | Content Sharing Guidelines | No superimposed watermark, logo, link, or promotional text |
| Stripe | Prohibited Businesses | "Sales of online traffic or engagement" is prohibited |
| EU | Digital Services Act (risk assessment obligations) | Examines inauthentic use and automated exploitation |

### 14.4 Final agent instruction

The blueprint is complete when the agent can demonstrate, in a single recorded session:

1. A Meta-signed comment webhook arriving
2. A keyword rule matching
3. A CRM contact being created with a non-null `trigger_event_id`
4. The filter chain approving the reply
5. The window guard passing
6. A YouTube budget check rejecting or approving based on the day's remaining 10,000 units
7. The reply being sent with an `external_comment_id` stored

That session is the product; everything else is scaffolding around it.

---

*End of document.*