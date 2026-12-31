# Security Specification — Clearline Firestore Rules (Phase 0 TDD)

## 1. Data Invariants

1. Every tenant document lives under `/orgs/{orgId}/...` and requires active membership in `/orgs/{orgId}/members/{uid}`.
2. Revoking a member document immediately revokes access to every tenant subcollection (Master Gate).
3. Users can never self-assign elevated roles (`owner`, `manager`) when joining an existing organization.
4. `socialAccounts` accepts encrypted ciphertext, nonce, auth tag, and key version only — never passwords, cookies, or proxies (INV-0.2).
5. `crmContacts` created from `comment_trigger` or `dm_trigger` must include a non-empty `triggerEventId` (INV-1).
6. `outboundActions` must always carry a non-empty `triggerEventId` (INV-1), and `dispatchStatus == 'sent'` locks terminal updates.
7. `hrmAttendance` must satisfy `clockOutMs > clockInMs`.
8. Unverified emails (`email_verified != true`) cannot perform writes.
9. All server timestamps (`createdAt`, `updatedAt`, `joinedAt`, `receivedAt`) must equal `request.time`.
10. All string and list fields have strict `.size()` bounds to prevent resource exhaustion.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)

1. Cross-tenant `get`/`list` on `/orgs/orgB/crmContacts` by an `orgA` member.
2. Shadow field injection on `socialAccounts` create (`{ ..., "password": "secret" }`).
3. Shadow field injection on `crmDeals` update (`{ "stage": "won", "isVerified": true }`).
4. Self-assigned `owner` role on `/orgs/existingOrg/members/attackerUid` create.
5. Unverified email (`email_verified: false`) writing to `/orgs/orgA/scheduledPosts/p1`.
6. Reactive CRM contact missing `triggerEventId` (`{ "source": "comment_trigger", "triggerEventId": "" }`).
7. Outbound action with empty `triggerEventId` (`{ "triggerEventId": "" }`).
8. Updating an `outboundActions` doc whose `dispatchStatus` is already `'sent'`.
9. Spoofed timestamp (`createdAt: new Date('2020-01-01')`) on `crmContacts` create.
10. Attendance record with `clockOutMs <= clockInMs`.
11. Resource poisoning with a 1500-char document ID (`isValidId` rejects > 128 chars).
12. Value poisoning on `crmDeals` update setting `valueCents: "not-a-number"`.
