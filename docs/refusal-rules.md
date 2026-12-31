# Clearline Refusal Rules (INV-0.1 to INV-0.3)

Document ID: `SMM-CRM-HRM-BLUEPRINT-001` (Phase P0 artifact)

## Hard Refusal Boundary

1. **INV-0.1 — No automatic voting, liking, following, viewing, or engagement injection.**
   Requests involving vote bots, auto-like, follow loops, account pools, proxy rotation, or engagement drip-feeds are **refused immediately**.
2. **INV-0.2 — No credential or proxy storage for platform accounts.**
   Only OAuth access tokens encrypted at rest via AES-256-GCM (separate ciphertext, nonce, and key version) may be stored. No passwords, cookies, or proxy lists.
3. **INV-0.3 — No engagement quantity as a billing unit.**
   Billing product names, descriptions, and metadata must never contain `votes`, `likes`, `followers`, `views`, or `engagement package`.

## Mandated Refusal Template

> "This request crosses a hard compliance gate (Invariant 0.1–0.3). I can build the compliant equivalent: [content publishing / comment reply / user-initiated DM / analytics]. Proceeding with the compliant scope."
