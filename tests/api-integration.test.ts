import assert from 'node:assert/strict';

const BASE = (process.env.TEST_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

let passed = 0;
let failed = 0;

async function apiTest(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function postJson(path: string, body: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, headers: res.headers, data };
}

async function main() {
  console.log(`\n=== Live HTTP API Sandbox Integration Tests (${BASE}) ===`);

  await apiTest('GET /api/health returns security headers & capability flags', async () => {
    const res = await fetch(`${BASE}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const data = (await res.json()) as { status: string; dayPt: string; capabilities: Record<string, boolean> };
    assert.equal(data.status, 'ok');
    assert.match(data.dayPt, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(typeof data.capabilities.vaultKeyConfigured, 'boolean');
  });

  await apiTest('GET /privacy and /data-deletion return HTTP 200 HTML', async () => {
    const p = await fetch(`${BASE}/privacy`);
    const d = await fetch(`${BASE}/data-deletion`);
    assert.equal(p.status, 200);
    assert.equal(d.status, 200);
    assert.match(await p.text(), /Privacy Policy/i);
    assert.match(await d.text(), /Data Deletion/i);
  });

  await apiTest('Unknown /api/* returns JSON 404 (not SPA HTML)', async () => {
    const res = await fetch(`${BASE}/api/does-not-exist`);
    assert.equal(res.status, 404);
    assert.match(res.headers.get('content-type') || '', /application\/json/);
  });

  await apiTest('Artifact allowlist serves blueprint and blocks path traversal', async () => {
    const ok = await fetch(`${BASE}/api/artifacts/blueprint`);
    assert.equal(ok.status, 200);
    const bad = await fetch(`${BASE}/api/artifacts/..%2Fpackage.json`);
    assert.equal(bad.status, 404);
  });

  await apiTest('GET /api/invariants/scan reports 12/12 passing', async () => {
    const res = await fetch(`${BASE}/api/invariants/scan`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as { passed: boolean; checks: unknown[] };
    assert.equal(data.passed, true);
    assert.equal(data.checks.length, 12);
  });

  await apiTest('Webhook raw-body verification rejects missing/bad signatures without parsing JSON', async () => {
    const verifyBad = await fetch(`${BASE}/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=bad&hub.challenge=123`);
    assert.equal(verifyBad.status, 403);

    const unsigned = await fetch(`${BASE}/api/webhooks/meta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"eventId":"evt_spoof"}',
    });
    assert.equal(unsigned.status, 401);
    const body = (await unsigned.json()) as { signatureValid: boolean; parsedJson: boolean };
    assert.equal(body.signatureValid, false);
    assert.equal(body.parsedJson, false);
  });

  await apiTest('POST /api/webhooks/sign-test passes clean and rejects tampered with 401', async () => {
    const ok = await postJson('/api/webhooks/sign-test', {
      platform: 'instagram',
      authorName: 'Maya Lin',
      commentText: 'Pricing?',
      tamper: false,
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.signatureValid, true);

    const bad = await postJson('/api/webhooks/sign-test', {
      platform: 'instagram',
      authorName: 'Tamper Test',
      commentText: 'Pricing?',
      tamper: true,
    });
    assert.equal(bad.status, 401);
    assert.equal(bad.data.signatureValid, false);
  });

  await apiTest('Vault encrypt/decrypt round-trip and tamper rejection (422)', async () => {
    const badShort = await postJson('/api/vault/encrypt', { token: 'x' });
    assert.equal(badShort.status, 400);

    const enc = await postJson('/api/vault/encrypt', { token: 'oauth_live_sandbox_test_9988' });
    assert.equal(enc.status, 200);
    assert.equal(enc.data.plaintextStored, false);

    const dec = await postJson('/api/vault/decrypt', {
      accessTokenEnc: enc.data.accessTokenEnc,
      tokenNonce: enc.data.tokenNonce,
      tokenAuthTag: enc.data.tokenAuthTag,
    });
    assert.equal(dec.status, 200);
    assert.equal(dec.data.verified, true);

    const tampered = await postJson('/api/vault/decrypt', {
      accessTokenEnc: enc.data.accessTokenEnc,
      tokenNonce: Buffer.alloc(8).toString('base64'),
      tokenAuthTag: enc.data.tokenAuthTag,
    });
    assert.equal(tampered.status, 422);
    assert.equal(tampered.data.status, 'reauth_required');
  });

  await apiTest('Content filter handles clean, quarantine, red-line, trailing !, and 400', async () => {
    assert.equal((await postJson('/api/filter/evaluate', { text: '' })).status, 400);
    assert.equal((await postJson('/api/filter/evaluate', { text: 'Here is our pricing guide.' })).data.decision, 'approved');
    assert.equal((await postJson('/api/filter/evaluate', { text: 'DM for promo today!' })).data.decision, 'quarantined');
    assert.equal((await postJson('/api/filter/evaluate', { text: 'auto vote!' })).data.decision, 'rejected');
    assert.equal((await postJson('/api/filter/evaluate', { text: 'V0T3 b.o.t package' })).data.decision, 'rejected');
  });

  await apiTest('Guards: Meta Window, YouTube Quota, TikTok pre-audit & watermark', async () => {
    const oldIso = new Date(Date.now() - 200 * 3600_000).toISOString();
    assert.equal(
      (await postJson('/api/guards/window', { messageType: 'private_reply', commentCreatedAtIso: oldIso })).data.allowed,
      false,
    );
    assert.equal(
      (await postJson('/api/guards/quota', { method: 'comments.insert', callsCount: 1, currentUsedDefault: 10000 })).data.allowed,
      false,
    );
    assert.equal(
      (await postJson('/api/guards/quota', { method: 'comments.insert', callsCount: 1, currentUsedDefault: 99999999 })).status,
      400,
    );
    assert.equal(
      (await postJson('/api/guards/tiktok', { tiktokAuditState: 'unaudited', requestedPrivacy: 'PUBLIC_TO_EVERYONE', hasWatermarkOrOverlay: false })).data.allowed,
      false,
    );
  });

  await apiTest('POST /api/automations/execute covers pass, DM>24h, YT quota, TikTok cap, red-line, local reject, create_lead, unmatched', async () => {
    const rules = [
      { id: 'r1', name: 'IG Pricing', platform: 'instagram', triggerType: 'comment_keyword', enabled: true, keywords: ['pricing'], actionType: 'private_reply', replyTemplate: 'Here is our pricing link.' },
      { id: 'r2', name: 'IG DM Pricing', platform: 'instagram', triggerType: 'dm_keyword', enabled: true, keywords: ['pricing'], actionType: 'private_reply', replyTemplate: 'Here is our DM pricing link.' },
      { id: 'r3', name: 'YT Pricing', platform: 'youtube', triggerType: 'comment_keyword', enabled: true, keywords: ['pricing'], actionType: 'reply_comment', replyTemplate: 'Thanks! Pricing page is in our bio.' },
      { id: 'r4', name: 'TT Private', platform: 'tiktok', triggerType: 'comment_keyword', enabled: true, keywords: ['pricing'], actionType: 'private_reply', replyTemplate: 'Pricing info!' },
      { id: 'r5', name: 'Bad RedLine', platform: 'facebook', triggerType: 'comment_keyword', enabled: true, keywords: ['boost'], actionType: 'reply_comment', replyTemplate: 'Try our auto vote!' },
      { id: 'r6', name: 'Bad Scam Score', platform: 'facebook', triggerType: 'comment_keyword', enabled: true, keywords: ['urgent'], actionType: 'reply_comment', replyTemplate: 'Urgent password needed for free money crypto giveaway' },
      { id: 'r7', name: 'Lead Only', platform: 'instagram', triggerType: 'comment_keyword', enabled: true, keywords: ['vip'], actionType: 'create_lead', replyTemplate: 'Internal lead only.' },
    ];

    const rPass = await postJson('/api/automations/execute', { platform: 'instagram', triggerType: 'comment_keyword', authorName: 'Maya', messageText: 'PR1C1NG?', eventAgeHours: 1, rules });
    assert.equal(rPass.data.canDispatch, true);
    assert.equal(rPass.data.incidentPayload, null);

    const rDmLate = await postJson('/api/automations/execute', { platform: 'instagram', triggerType: 'dm_keyword', authorName: 'Chris', messageText: 'pricing?', eventAgeHours: 30, rules });
    assert.equal(rDmLate.data.canDispatch, false);
    assert.equal((rDmLate.data.incidentPayload as { invariantId: string }).invariantId, 'INV-2');

    const rYtOk = await postJson('/api/automations/execute', { platform: 'youtube', triggerType: 'comment_keyword', authorName: 'Dev', messageText: 'pricing?', currentYoutubeUsedDefault: 200, rules });
    assert.equal(rYtOk.data.canDispatch, true);
    assert.equal((rYtOk.data.quotaCheck as { afterUsed: number }).afterUsed, 250);

    const rYtFull = await postJson('/api/automations/execute', { platform: 'youtube', triggerType: 'comment_keyword', authorName: 'Dev', messageText: 'pricing?', currentYoutubeUsedDefault: 10000, rules });
    assert.equal(rYtFull.data.canDispatch, false);
    assert.equal((rYtFull.data.incidentPayload as { invariantId: string }).invariantId, 'INV-5');

    const rTtCap = await postJson('/api/automations/execute', { platform: 'tiktok', triggerType: 'comment_keyword', authorName: 'Kai', messageText: 'pricing?', rules });
    assert.equal(rTtCap.data.canDispatch, false);
    assert.equal((rTtCap.data.incidentPayload as { invariantId: string }).invariantId, 'INV-2');

    const rRed = await postJson('/api/automations/execute', { platform: 'facebook', triggerType: 'comment_keyword', authorName: 'Bad', messageText: 'boost me', rules });
    assert.equal(rRed.data.canDispatch, false);
    assert.equal((rRed.data.incidentPayload as { invariantId: string }).invariantId, 'INV-0.1');

    const rScore = await postJson('/api/automations/execute', { platform: 'facebook', triggerType: 'comment_keyword', authorName: 'Scam', messageText: 'urgent help', rules });
    assert.equal(rScore.data.canDispatch, false);
    assert.equal((rScore.data.incidentPayload as { invariantId: string }).invariantId, 'INV-9');

    const rLead = await postJson('/api/automations/execute', { platform: 'instagram', triggerType: 'comment_keyword', authorName: 'VIP', messageText: 'vip access', rules });
    assert.equal(rLead.data.matched, true);
    assert.equal(rLead.data.canDispatch, false);
    assert.equal(rLead.data.incidentPayload, null);

    const rMiss = await postJson('/api/automations/execute', { platform: 'instagram', triggerType: 'comment_keyword', authorName: 'Fan', messageText: 'nice lighting', rules });
    assert.equal(rMiss.data.matched, false);
  });

  await apiTest('Billing scan, decision tree, 7-step demo, and demo-request lead form', async () => {
    const cleanBill = await postJson('/api/billing/scan', { items: [{ name: 'Analytics Overview', description: 'Team reviews and previews' }] });
    assert.equal(cleanBill.data.compliant, true);
    const badBill = await postJson('/api/billing/scan', { items: [{ name: '10k Likes', description: 'Engagement package' }] });
    assert.equal(badBill.data.compliant, false);

    assert.equal((await postJson('/api/decision-tree/check', { requestText: 'vote bot!' })).data.verdict, 'REFUSE');
    assert.equal((await postJson('/api/demo/run-seven-step', { keyword: 'pricing', commentText: 'send PR1C1NG', replyTemplate: 'Here is our pricing guide.' })).data.canDispatch, true);
    assert.equal((await postJson('/api/leads/demo-request', { email: 'not-an-email', agency: 'A' })).status, 400);
    assert.equal((await postJson('/api/leads/demo-request', { email: 'ops@agency.com', agency: 'Harborline Digital', teamSize: '5–15 seats' })).status, 201);
  });

  await apiTest('6-platform OAuth directory, PKCE URL builder, YouTube proxy, and LinkedIn/X automations', async () => {
    const provRes = await fetch(`${BASE}/api/oauth/providers`);
    assert.equal(provRes.status, 200);
    const provData = (await provRes.json()) as { providers: Array<{ id: string; minimalScopes: string[] }> };
    const ids = provData.providers.map((p) => p.id);
    for (const expected of ['instagram', 'facebook', 'youtube', 'tiktok', 'linkedin', 'x']) {
      assert.ok(ids.includes(expected), `Missing provider ${expected}`);
    }

    const ytUrl = await postJson('/api/oauth/authorize-url', {
      platform: 'youtube',
      requestedScopes: ['https://www.googleapis.com/auth/youtube.upload', 'malicious_admin_scope'],
    });
    assert.equal(ytUrl.status, 200);
    assert.equal(ytUrl.data.pkceMethod, 'S256');
    assert.ok(!(ytUrl.data.scopes as string[]).includes('malicious_admin_scope'));

    const xUrl = await postJson('/api/oauth/authorize-url', { platform: 'x' });
    assert.equal(xUrl.status, 200);
    assert.equal(xUrl.data.pkceMethod, 'S256');

    const badPlat = await postJson('/api/oauth/authorize-url', { platform: 'myspace' });
    assert.equal(badPlat.status, 400);

    const ytLookup = await postJson('/api/explorer/youtube-channels', { handleOrId: '@YouTubeDevelopers' });
    assert.ok([200, 400, 403, 502].includes(ytLookup.status));

    const liRules = [
      { id: 'r_li', name: 'LinkedIn Reply', platform: 'linkedin', triggerType: 'comment_keyword', enabled: true, keywords: ['pricing'], actionType: 'reply_comment', replyTemplate: 'Here is our pricing guide.' },
      { id: 'r_x_dm', name: 'X DM Block', platform: 'x', triggerType: 'comment_keyword', enabled: true, keywords: ['pricing'], actionType: 'private_reply', replyTemplate: 'Pricing details.' },
    ];
    const liOk = await postJson('/api/automations/execute', { platform: 'linkedin', triggerType: 'comment_keyword', authorName: 'Alex', messageText: 'Pricing?', rules: liRules });
    assert.equal(liOk.data.canDispatch, true);

    const xBlocked = await postJson('/api/automations/execute', { platform: 'x', triggerType: 'comment_keyword', authorName: 'Sam', messageText: 'Pricing?', rules: liRules });
    assert.equal(xBlocked.data.canDispatch, false);
    assert.equal((xBlocked.data.incidentPayload as { invariantId: string }).invariantId, 'INV-2');
  });

  await apiTest('GET /api/oauth/callback/:provider handles code, escapes errors, and 404s unknown', async () => {
    const okRes = await fetch(`${BASE}/api/oauth/callback/instagram?code=SECRET_CODE_12345&state=st_abcdef123456`);
    const okBody = await okRes.text();
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('cache-control'), 'no-store');
    assert.ok(!okBody.includes('SECRET_CODE_12345'), 'Must never echo raw authorization code');
    assert.ok(okBody.includes('Instagram Business'));

    const errRes = await fetch(`${BASE}/api/oauth/callback/youtube?error=access_denied&error_description=${encodeURIComponent('<script>alert(1)</script>')}`);
    const errBody = await errRes.text();
    assert.equal(errRes.status, 400);
    assert.ok(!errBody.includes('<script>'), 'Must HTML-escape error_description');
    assert.ok(errBody.includes('&lt;script&gt;'));

    const badRes = await fetch(`${BASE}/api/oauth/callback/myspace`);
    assert.equal(badRes.status, 404);
  });

  console.log(`\nLive API Sandbox Integration Suite Complete: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
