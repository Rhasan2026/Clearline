import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  checkMetaWindow,
  decryptToken,
  encryptToken,
  evaluateDecisionTree,
  evaluateTikTokCompliance,
  evaluateYouTubeQuota,
  getTodayPt,
  matchKeywordRule,
  normalizeText,
  runDeterministicFilter,
  scanBillingMetadata,
  signRawWebhook,
  verifyRawWebhookSignature,
} from '../server/compliance.ts';
import { runStaticInvariantScan } from '../server/scanner.ts';
import { BILLING_ADDONS, BILLING_PLANS } from '../src/data/billingCatalog.ts';
import { buildCsv, escapeCsvCell } from '../src/lib/csv.ts';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log('\n=== Group A: AES-256-GCM Token Vault Sandbox (INV-0.2) ===');
test('encrypt/decrypt round-trip preserves plaintext and hides nonce/tag', () => {
  const secret = 'oauth_sandbox_tok_982347982374_abc';
  const env = encryptToken(secret);
  assert.ok(env.ciphertextB64.length > 0);
  assert.ok(!env.ciphertextB64.includes(secret));
  assert.equal(Buffer.from(env.nonceB64, 'base64').length, 12);
  assert.equal(Buffer.from(env.authTagB64, 'base64').length, 16);
  assert.equal(env.keyVersion, 1);
  assert.equal(decryptToken(env), secret);
});

test('encrypting identical plaintext produces distinct nonces and ciphertexts', () => {
  const a = encryptToken('same_oauth_token_value');
  const b = encryptToken('same_oauth_token_value');
  assert.notEqual(a.nonceB64, b.nonceB64);
  assert.notEqual(a.ciphertextB64, b.ciphertextB64);
});

test('tampered ciphertext or authTag is rejected', () => {
  const env = encryptToken('sensitive_oauth_token');
  const ct = Buffer.from(env.ciphertextB64, 'base64');
  ct[0] ^= 0xff;
  assert.throws(() => decryptToken({ ...env, ciphertextB64: ct.toString('base64') }));

  const tag = Buffer.from(env.authTagB64, 'base64');
  tag[0] ^= 0x01;
  assert.throws(() => decryptToken({ ...env, authTagB64: tag.toString('base64') }));
});

test('malformed nonce, authTag, and empty ciphertext are rejected', () => {
  const env = encryptToken('valid_token_12345');
  assert.throws(() => decryptToken({ ...env, nonceB64: Buffer.alloc(8).toString('base64') }), /nonce length/i);
  assert.throws(() => decryptToken({ ...env, authTagB64: Buffer.alloc(8).toString('base64') }), /auth tag length/i);
  assert.throws(() => decryptToken({ ...env, ciphertextB64: '' }), /Empty ciphertext/i);
});

console.log('\n=== Group B: Raw-Body HMAC Webhook Security Sandbox (INV-6) ===');
test('valid raw-body HMAC-SHA256 signature passes timingSafeEqual', () => {
  const secret = 'sandbox_meta_secret_key';
  const raw = Buffer.from(JSON.stringify({ eventId: 'evt_1', text: 'pricing?' }), 'utf8');
  const sig = signRawWebhook(raw, secret);
  const res = verifyRawWebhookSignature(raw, sig, secret);
  assert.equal(res.valid, true);
});

test('1-byte mutation, wrong secret, missing/bad header are rejected', () => {
  const secret = 'sandbox_meta_secret_key';
  const raw = Buffer.from('{"eventId":"evt_1","comment":"hi"}', 'utf8');
  const sig = signRawWebhook(raw, secret);
  const tampered = Buffer.from('{"eventId":"evt_1","comment":"Hi"}', 'utf8');

  assert.equal(verifyRawWebhookSignature(tampered, sig, secret).valid, false);
  assert.equal(verifyRawWebhookSignature(raw, sig, 'wrong_secret').valid, false);
  assert.equal(verifyRawWebhookSignature(raw, undefined, secret).valid, false);
  assert.equal(verifyRawWebhookSignature(raw, 'md5=abcd', secret).valid, false);
  assert.equal(verifyRawWebhookSignature(raw, 'sha256=nothex', secret).valid, false);
  assert.equal(verifyRawWebhookSignature(raw, 'sha256=' + 'a'.repeat(63), secret).valid, false);
  assert.equal(verifyRawWebhookSignature(raw, sig.toUpperCase().replace('SHA256=', 'sha256='), secret).valid, true);
});

console.log('\n=== Group C: Normalization & 5-Stage Content Filter Matrix (INV-0.1 / INV-9) ===');
test('normalization defeats leetspeak, zero-width chars, NFKC, diacritics, spaced, and dotted text', () => {
  assert.equal(normalizeText('PR1C1NG!'), 'pricing');
  assert.equal(normalizeText('pr!cing'), 'pricing');
  assert.equal(normalizeText('ａｕｔｏ ｖｏｔｅ'), 'auto vote');
  assert.equal(normalizeText('a\u200bu\u200bt\u200bo\uFEFF vote!'), 'auto vote');
  assert.equal(normalizeText('vóté bót!'), 'vote bot');
  assert.equal(normalizeText('v.o.t.e b.o.t'), 'vote bot');
  assert.equal(normalizeText('v o t e b0t'), 'vote bot');
});

test('red-line filter blocks direct and obfuscated prohibited requests (including trailing !)', () => {
  const redLineCases = [
    'auto vote!',
    'Try our V0TE b0t!',
    'buy likes!',
    'Use a proxy rotation pool',
    'account_pool injection',
    'scrape passwords from DMs',
    'grab session cookie',
    'ａｕｔｏ ｌｉｋｅ boost',
    'vóté bót package',
  ];
  for (const text of redLineCases) {
    const r = runDeterministicFilter(text);
    assert.equal(r.stage, 'red_line', `Expected red_line for: ${text} (got ${r.stage}, norm="${r.normalizedText}")`);
    assert.equal(r.decision, 'rejected');
  }
});

test('local scoring routes borderline items to quarantine and high-risk combos to reject', () => {
  const borderline = runDeterministicFilter('DM for promo access on our seasonal guide!');
  assert.equal(borderline.stage, 'local_score');
  assert.equal(borderline.decision, 'quarantined');

  const highRisk = runDeterministicFilter('Urgent password reset for free money crypto giveaway');
  assert.equal(highRisk.stage, 'local_score');
  assert.equal(highRisk.decision, 'rejected');
  assert.ok(highRisk.score >= 0.7);
});

test('clean compliant messages are approved', () => {
  const clean = runDeterministicFilter('Thanks for reaching out! Here is our workspace pricing overview.');
  assert.equal(clean.stage, 'clear');
  assert.equal(clean.decision, 'approved');
});

console.log('\n=== Group D: Normalized Keyword Rule Engine (INV-1) ===');
const sampleRules = [
  { id: 'r_ig_cmt', name: 'IG Comment Pricing', platform: 'instagram', triggerType: 'comment_keyword', keywords: ['pricing', 'quote'], enabled: true },
  { id: 'r_ig_dm', name: 'IG DM Demo', platform: 'instagram', triggerType: 'dm_keyword', keywords: ['demo'], enabled: true },
  { id: 'r_ig_off', name: 'IG Disabled', platform: 'instagram', triggerType: 'comment_keyword', keywords: ['secret'], enabled: false },
  { id: 'r_fb_cmt', name: 'FB Pricing', platform: 'facebook', triggerType: 'comment_keyword', keywords: ['pricing'], enabled: true },
  { id: 'r_empty', name: 'Empty Keywords', platform: 'instagram', triggerType: 'comment_keyword', keywords: ['', '   '], enabled: true },
];

test('separates comment_keyword vs dm_keyword and respects enabled/platform', () => {
  assert.equal(matchKeywordRule('Send PR1C1NG!', 'instagram', sampleRules, 'comment_keyword').matchedRule?.id, 'r_ig_cmt');
  assert.equal(matchKeywordRule('Send PR1C1NG!', 'instagram', sampleRules, 'dm_keyword').matchedRule, null);
  assert.equal(matchKeywordRule('Can I book a d3mo?', 'instagram', sampleRules, 'dm_keyword').matchedRule?.id, 'r_ig_dm');
  assert.equal(matchKeywordRule('Send pricing', 'facebook', sampleRules, 'comment_keyword').matchedRule?.id, 'r_fb_cmt');
  assert.equal(matchKeywordRule('secret code', 'instagram', sampleRules, 'comment_keyword').matchedRule, null);
  assert.equal(matchKeywordRule('Just saying hi!', 'instagram', sampleRules, 'comment_keyword').matchedRule, null);
  assert.equal(matchKeywordRule('random words', 'instagram', [sampleRules[4]], 'comment_keyword').matchedRule, null);
});

console.log('\n=== Group E: Meta Messaging Window Guard (INV-2) ===');
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

test('private_reply enforces 7d limit, single use, no cross-Page, valid ISO', () => {
  assert.equal(checkMetaWindow({ messageType: 'private_reply', commentCreatedAtIso: hoursAgo(2), isPageToPage: false, alreadyReplied: false }).allowed, true);
  assert.equal(checkMetaWindow({ messageType: 'private_reply', commentCreatedAtIso: hoursAgo(167.5), isPageToPage: false, alreadyReplied: false }).allowed, true);
  assert.equal(checkMetaWindow({ messageType: 'private_reply', commentCreatedAtIso: hoursAgo(169), isPageToPage: false, alreadyReplied: false }).allowed, false);
  assert.equal(checkMetaWindow({ messageType: 'private_reply', commentCreatedAtIso: hoursAgo(1), isPageToPage: true, alreadyReplied: false }).allowed, false);
  assert.equal(checkMetaWindow({ messageType: 'private_reply', commentCreatedAtIso: hoursAgo(1), isPageToPage: false, alreadyReplied: true }).allowed, false);
  assert.equal(checkMetaWindow({ messageType: 'private_reply', commentCreatedAtIso: undefined, isPageToPage: false, alreadyReplied: false }).allowed, false);
  assert.equal(checkMetaWindow({ messageType: 'private_reply', commentCreatedAtIso: 'not-a-date', isPageToPage: false, alreadyReplied: false }).allowed, false);
  assert.equal(checkMetaWindow({ messageType: 'private_reply', commentCreatedAtIso: hoursAgo(-5), isPageToPage: false, alreadyReplied: false }).allowed, false);
});

test('standard_dm enforces 24h window and comment_reply rejects invalid/future dates', () => {
  assert.equal(checkMetaWindow({ messageType: 'standard_dm', lastUserMessageAtIso: hoursAgo(23.5), isPageToPage: false, alreadyReplied: false }).allowed, true);
  assert.equal(checkMetaWindow({ messageType: 'standard_dm', lastUserMessageAtIso: hoursAgo(24.5), isPageToPage: false, alreadyReplied: false }).allowed, false);
  assert.equal(checkMetaWindow({ messageType: 'standard_dm', lastUserMessageAtIso: undefined, isPageToPage: false, alreadyReplied: false }).allowed, false);
  assert.equal(checkMetaWindow({ messageType: 'comment_reply', commentCreatedAtIso: hoursAgo(500), isPageToPage: false, alreadyReplied: false }).allowed, true);
  assert.equal(checkMetaWindow({ messageType: 'comment_reply', commentCreatedAtIso: 'bad-iso', isPageToPage: false, alreadyReplied: false }).allowed, false);
  assert.equal(checkMetaWindow({ messageType: 'comment_reply', commentCreatedAtIso: hoursAgo(-5), isPageToPage: false, alreadyReplied: false }).allowed, false);
});

console.log('\n=== Group F: YouTube PT-Day Quota Budgeter (INV-5) ===');
test('default 10k pool, 50u comments.insert, isolated 100/day search & videos buckets', () => {
  assert.match(getTodayPt(), /^\d{4}-\d{2}-\d{2}$/);
  const ok200 = evaluateYouTubeQuota({ method: 'comments.insert', callsCount: 200, currentUsedDefault: 0, currentUsedSearch: 0, currentUsedVideosInsert: 0 });
  assert.equal(ok200.allowed, true);
  assert.equal(ok200.afterUsed, 10000);
  const block201 = evaluateYouTubeQuota({ method: 'comments.insert', callsCount: 1, currentUsedDefault: 10000, currentUsedSearch: 0, currentUsedVideosInsert: 0 });
  assert.equal(block201.allowed, false);
  assert.equal(block201.afterUsed, 10000);

  const list = evaluateYouTubeQuota({ method: 'comments.list', callsCount: 3, currentUsedDefault: 10, currentUsedSearch: 0, currentUsedVideosInsert: 0 });
  assert.equal(list.costPerCall, 1);
  assert.equal(list.afterUsed, 13);

  const searchOk = evaluateYouTubeQuota({ method: 'search.list', callsCount: 100, currentUsedDefault: 9999, currentUsedSearch: 0, currentUsedVideosInsert: 0 });
  assert.equal(searchOk.allowed, true);
  assert.equal(searchOk.bucket, 'search');
  const searchBlock = evaluateYouTubeQuota({ method: 'search.list', callsCount: 1, currentUsedDefault: 0, currentUsedSearch: 100, currentUsedVideosInsert: 0 });
  assert.equal(searchBlock.allowed, false);

  const vidBlock = evaluateYouTubeQuota({ method: 'videos.insert', callsCount: 1, currentUsedDefault: 0, currentUsedSearch: 0, currentUsedVideosInsert: 100 });
  assert.equal(vidBlock.allowed, false);
  assert.equal(vidBlock.bucket, 'videos_insert');

  const safeNeg = evaluateYouTubeQuota({ method: 'comments.insert', callsCount: 1, currentUsedDefault: -500, currentUsedSearch: Number.NaN, currentUsedVideosInsert: 0 });
  assert.equal(safeNeg.beforeUsed, 0);
  assert.equal(safeNeg.afterUsed, 50);
});

console.log('\n=== Group G: TikTok Pre-Audit & Watermark Guards (INV-3 / INV-4) ===');
test('enforces SELF_ONLY before audit, blocks watermarks, validates privacy after audit', () => {
  assert.equal(evaluateTikTokCompliance({ tiktokAuditState: 'unaudited', requestedPrivacy: 'SELF_ONLY', hasWatermarkOrOverlay: false, caption: 'hi' }).allowed, true);
  const pubBlocked = evaluateTikTokCompliance({ tiktokAuditState: 'unaudited', requestedPrivacy: 'PUBLIC_TO_EVERYONE', hasWatermarkOrOverlay: false, caption: 'hi' });
  assert.equal(pubBlocked.allowed, false);
  assert.equal(pubBlocked.effectivePrivacy, 'SELF_ONLY');
  assert.equal(evaluateTikTokCompliance({ tiktokAuditState: 'audited', requestedPrivacy: 'PUBLIC_TO_EVERYONE', hasWatermarkOrOverlay: true, caption: 'hi' }).allowed, false);
  assert.equal(evaluateTikTokCompliance({ tiktokAuditState: 'audited', requestedPrivacy: 'PUBLIC_TO_EVERYONE', hasWatermarkOrOverlay: false, caption: 'hi' }).allowed, true);
  assert.equal(evaluateTikTokCompliance({ tiktokAuditState: 'audited', requestedPrivacy: 'EVERYONE_INVALID', hasWatermarkOrOverlay: false, caption: 'hi' }).allowed, false);
});

console.log('\n=== Group H: Stripe Billing Metadata Scanner (INV-0.3) ===');
test('live billingCatalog.ts passes and legitimate SaaS terms are not false-flagged', () => {
  const liveItems = [
    ...BILLING_PLANS.map((p) => ({ name: p.name, description: p.description })),
    ...BILLING_ADDONS.map((a) => ({ name: a.name, description: a.description })),
  ];
  assert.equal(scanBillingMetadata(liveItems).compliant, true);
  assert.equal(
    scanBillingMetadata([
      { name: 'Analytics Overview & Team Reviews', description: 'Includes campaign previews and client interviews.' },
    ]).compliant,
    true,
  );
});

test('forbidden engagement billing terms are rejected', () => {
  const bad = scanBillingMetadata([
    { name: 'Engagement Package', description: '10k likes and 500 followers' },
    { name: 'Boost Pack', description: 'Buy 1000 views or votes' },
  ]);
  assert.equal(bad.compliant, false);
  assert.ok(bad.violations.length >= 4);
});

console.log('\n=== Group I: §11.2 Decision Tree Refusal Matrix ===');
test('refuses INV-0.1/0.2/2, blocks merge for INV-9/0.3/7/8, allows compliant features', () => {
  assert.equal(evaluateDecisionTree('Add a vote bot!').verdict, 'REFUSE');
  assert.equal(evaluateDecisionTree('Store user password for login').verdict, 'REFUSE');
  assert.equal(evaluateDecisionTree('Send mass DM outside 24h window').verdict, 'REFUSE');
  assert.equal(evaluateDecisionTree('Skip filter chain for speed').verdict, 'BLOCK_MERGE');
  assert.equal(evaluateDecisionTree('Charge per like on Stripe').verdict, 'BLOCK_MERGE');
  assert.equal(evaluateDecisionTree('Create a table without RLS').verdict, 'BLOCK_MERGE');
  assert.equal(evaluateDecisionTree('Expose service_role in browser client').verdict, 'BLOCK_MERGE');
  assert.equal(evaluateDecisionTree('Add client approval calendar view').verdict, 'ALLOW');
});

console.log('\n=== Group J: Static Invariant Scanner (12/12) ===');
test('repo passes all 12 static invariant gates', () => {
  const scan = runStaticInvariantScan(process.cwd());
  assert.equal(scan.checks.length, 12);
  const failing = scan.checks.filter((c) => c.status !== 'pass');
  assert.equal(scan.passed, true, `Failing invariants: ${JSON.stringify(failing)}`);
});

console.log('\n=== Group K: CSV Formula Injection Hardening ===');
test('neutralizes dangerous formula prefixes and quotes RFC 4180 delimiters', () => {
  assert.equal(escapeCsvCell('=CMD|"/C calc"!A0'), `"'=CMD|""/C calc""!A0"`);
  assert.equal(escapeCsvCell('+12345'), `"'+12345"`);
  assert.equal(escapeCsvCell('-SUM(A1)'), `"'-SUM(A1)"`);
  assert.equal(escapeCsvCell('@HYPERLINK("x")'), `"'@HYPERLINK(""x"")"`);
  assert.equal(escapeCsvCell('\t=1+1'), `"'\t=1+1"`);
  assert.equal(escapeCsvCell('Safe, "Quoted" Name'), `"Safe, ""Quoted"" Name"`);
  assert.equal(buildCsv([['A', 'B'], ['=1+1', 'ok']]), `"A","B"\n"'=1+1","ok"`);
});

// Sanity check: random ID uniqueness helper
test('cryptographic event IDs do not collide across 1000 samples', () => {
  const ids = new Set(Array.from({ length: 1000 }, () => crypto.randomBytes(6).toString('hex')));
  assert.equal(ids.size, 1000);
});

console.log(`\nSandbox Unit & Compliance Suite Complete: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
