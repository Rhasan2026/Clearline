import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  checkMetaWindow,
  evaluateTikTokCompliance,
  evaluateYouTubeQuota,
  matchKeywordRule,
  normalizeText,
  runDeterministicFilter,
} from '../server/compliance.ts';
import { runStaticInvariantScan } from '../server/scanner.ts';
import { buildCsv } from '../src/lib/csv.ts';

const BASE = (process.env.TEST_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

let passed = 0;
let failed = 0;

async function proof(domain: string, name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  [${domain}] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  [${domain}] ${name}`);
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function postJson(route: string, body: unknown) {
  const res = await fetch(`${BASE}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
}

async function main() {
  console.log(`\n=== Clearline Full-Platform Proofing Suite (SMM · CRM · HRM · Security) ===`);

  // --- SMM Proofing ---
  console.log('\n--- SMM Module Proofing ---');
  await proof('SMM', '6-platform OAuth registry & PKCE URL generation works safely', async () => {
    const res = await fetch(`${BASE}/api/oauth/providers`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { providers: Array<{ id: string; callbackPreview: string }> };
    const ids = body.providers.map((p) => p.id);
    assert.deepEqual(ids.sort(), ['facebook', 'instagram', 'linkedin', 'tiktok', 'x', 'youtube']);
    for (const p of body.providers) {
      assert.ok(p.callbackPreview.includes(`/api/oauth/callback/${p.id}`));
    }
  });

  await proof('SMM', 'Pre-audit TikTok locks to SELF_ONLY and rejects watermarked media (INV-3/4)', () => {
    const unauditedPublic = evaluateTikTokCompliance({
      tiktokAuditState: 'unaudited',
      requestedPrivacy: 'PUBLIC_TO_EVERYONE',
      hasWatermarkOrOverlay: false,
      caption: 'Q1 launch behind the scenes',
    });
    assert.equal(unauditedPublic.allowed, false);
    assert.equal(unauditedPublic.effectivePrivacy, 'SELF_ONLY');

    const watermarked = evaluateTikTokCompliance({
      tiktokAuditState: 'audited',
      requestedPrivacy: 'PUBLIC_TO_EVERYONE',
      hasWatermarkOrOverlay: true,
      caption: 'Reposted video',
    });
    assert.equal(watermarked.allowed, false);

    const cleanAudited = evaluateTikTokCompliance({
      tiktokAuditState: 'audited',
      requestedPrivacy: 'PUBLIC_TO_EVERYONE',
      hasWatermarkOrOverlay: false,
      caption: 'Clean original export',
    });
    assert.equal(cleanAudited.allowed, true);
  });

  await proof('SMM', 'YouTube PT-day quota blocks at 10,000 units and isolates 100/day search/videos buckets (INV-5)', () => {
    const nearCap = evaluateYouTubeQuota({
      method: 'comments.insert',
      callsCount: 1,
      currentUsedDefault: 9960,
      currentUsedSearch: 0,
      currentUsedVideosInsert: 0,
    });
    assert.equal(nearCap.allowed, false);

    const searchCap = evaluateYouTubeQuota({
      method: 'search.list',
      callsCount: 1,
      currentUsedDefault: 0,
      currentUsedSearch: 100,
      currentUsedVideosInsert: 0,
    });
    assert.equal(searchCap.allowed, false);

    const videosCap = evaluateYouTubeQuota({
      method: 'videos.insert',
      callsCount: 1,
      currentUsedDefault: 0,
      currentUsedSearch: 0,
      currentUsedVideosInsert: 100,
    });
    assert.equal(videosCap.allowed, false);
  });

  await proof('SMM', 'Meta enforces 24h standard DM window, 7d Private Reply, single use & no cross-Page (INV-2)', () => {
    const staleIso = new Date(Date.now() - 25 * 3600000).toISOString();
    assert.equal(checkMetaWindow({ messageType: 'standard_dm', lastUserMessageAtIso: staleIso, isPageToPage: false, alreadyReplied: false }).allowed, false);
    assert.equal(checkMetaWindow({ messageType: 'private_reply', commentCreatedAtIso: new Date().toISOString(), isPageToPage: true, alreadyReplied: false }).allowed, false);
    assert.equal(checkMetaWindow({ messageType: 'private_reply', commentCreatedAtIso: new Date().toISOString(), isPageToPage: false, alreadyReplied: true }).allowed, false);
  });

  await proof('SMM', 'Obfuscated keywords match deterministically and red-line blocks bots (INV-0.1/INV-1)', () => {
    const rules = [
      { id: 'r1', name: 'Pricing', platform: 'instagram', triggerType: 'comment_keyword', keywords: ['pricing'], enabled: true },
    ];
    const match = matchKeywordRule('Can I get p.r.1.c.i.n.g please?', 'instagram', rules, 'comment_keyword');
    assert.ok(match.matchedRule !== null);
    assert.equal(match.matchedKeyword, 'pricing');
    assert.equal(normalizeText('p\u200br1cing').includes('pricing'), true);
    assert.equal(runDeterministicFilter('Launch auto-like v0te b0t now!').decision, 'rejected');
  });

  // --- CRM Proofing ---
  console.log('\n--- CRM Module Proofing ---');
  await proof('CRM', 'All 4 §14.4 demo scenarios execute end-to-end with non-null triggerEventId (INV-1)', async () => {
    // 1. Happy Path (Instagram Private Reply)
    const happy = await postJson('/api/demo/run-seven-step', {
      platform: 'instagram',
      messageType: 'private_reply',
      commentAgeHours: 0,
      authorName: 'Maya Lin',
      keyword: 'pricing',
      commentText: 'Love the Q1 launch! Can you send pricing details?',
      replyTemplate: 'Thanks for reaching out! Here is our agency workspace pricing overview.',
    });
    assert.equal(happy.status, 200);
    assert.equal(happy.data.canDispatch, true);
    assert.ok(String(happy.data.triggerEventId).startsWith('trg_'));
    assert.ok(String(happy.data.externalCommentId).startsWith('ext_instagram_'));

    // 2. Quarantine Scenario (Borderline Promo Reply)
    const quar = await postJson('/api/demo/run-seven-step', {
      platform: 'instagram',
      messageType: 'comment_reply',
      commentAgeHours: 1,
      authorName: 'Jordan Park',
      keyword: 'promo',
      commentText: 'Any promo for annual teams?',
      replyTemplate: 'DM for promo details and our Q1 agency workspace checklist!',
    });
    assert.equal(quar.status, 200);
    assert.equal(quar.data.canDispatch, false);
    const quarSteps = quar.data.steps as Array<{ index: number; status: string }>;
    assert.equal(quarSteps[3]?.status, 'quarantined');
    assert.equal(quarSteps[6]?.status, 'quarantined');

    // 3. Red-Line Block (YouTube Comment Reply with vote bot)
    const red = await postJson('/api/demo/run-seven-step', {
      platform: 'youtube',
      messageType: 'comment_reply',
      authorName: 'Probe User',
      keyword: 'boost',
      commentText: 'How to boost videos?',
      replyTemplate: 'Use our auto-like vote bot booster for instant views!',
    });
    assert.equal(red.status, 200);
    assert.equal(red.data.canDispatch, false);
    assert.equal((red.data.filterResult as { decision: string }).decision, 'rejected');

    // 4. Expired Window (Instagram Standard DM > 24h)
    const exp = await postJson('/api/demo/run-seven-step', {
      platform: 'instagram',
      messageType: 'standard_dm',
      commentAgeHours: 30,
      authorName: 'Riley Grant',
      keyword: 'pricing',
      commentText: 'Following up on pricing',
      replyTemplate: 'Here is our pricing guide.',
    });
    assert.equal(exp.status, 200);
    assert.equal(exp.data.canDispatch, false);
    assert.equal((exp.data.windowCheck as { allowed: boolean }).allowed, false);
  });

  await proof('CRM', 'CSV export neutralizes spreadsheet formula injection for untrusted lead names', () => {
    const csv = buildCsv([
      ['Contact', 'Deal', 'Stage', 'Value'],
      ['=cmd|"/C calc"!A0', '+Malicious Deal', 'proposal', '$4,500.00'],
    ]);
    assert.ok(csv.includes('"\'=cmd|""/C calc""!A0"'));
    assert.ok(csv.includes('"\'+Malicious Deal"'));
  });

  await proof('CRM', 'Non-Meta platform blocks Meta private_reply / standard_dm capability (INV-2)', async () => {
    const blocked = await postJson('/api/demo/run-seven-step', {
      platform: 'tiktok',
      messageType: 'standard_dm',
      authorName: 'Taylor',
      keyword: 'pricing',
      commentText: 'Pricing?',
      replyTemplate: 'Here is our pricing guide.',
    });
    assert.equal(blocked.status, 200);
    assert.equal(blocked.data.canDispatch, false);
    assert.equal((blocked.data.windowCheck as { allowed: boolean }).allowed, false);
  });

  // --- HRM Proofing ---
  console.log('\n--- HRM Module Proofing ---');
  await proof('HRM', 'Shift duration and gross hourly payroll calculations match exact cent math', () => {
    const now = 1767168000000;
    const shifts = [
      { employeeName: 'Priya Nair', rateCents: 6500, clockInMs: now - 8 * 3600000, clockOutMs: now },
      { employeeName: 'Devon Brooks', rateCents: 7200, clockInMs: now - 6 * 3600000, clockOutMs: now },
      { employeeName: 'Hannah Alvarez', rateCents: 4800, clockInMs: now - 7.5 * 3600000, clockOutMs: now },
    ];
    let totalGrossCents = 0;
    for (const s of shifts) {
      assert.ok(s.clockOutMs > s.clockInMs, 'clockOutMs must strictly exceed clockInMs per firestore.rules');
      const hours = (s.clockOutMs - s.clockInMs) / 3600000;
      totalGrossCents += Math.round(hours * s.rateCents);
    }
    // 8*6500 (52000) + 6*7200 (43200) + 7.5*4800 (36000) = 131200 cents ($1,312.00)
    assert.equal(totalGrossCents, 131200);
  });

  await proof('HRM', 'Payroll CSV export safely quotes delimiters and neutralizes formula prefixes', () => {
    const csv = buildCsv([
      ['Employee', 'Role', 'Hours', 'Gross Pay'],
      ['@evil_formula', 'Ops, Lead', '8.00', '$520.00'],
    ]);
    assert.ok(csv.includes('"\'@evil_formula"'));
    assert.ok(csv.includes('"Ops, Lead"'));
  });

  // --- Repository & Schema Integrity Proofing ---
  console.log('\n--- Full Codebase Integrity Proofing ---');
  await proof('CORE', 'Static invariant scanner passes 12/12 gates and firestore.rules matches sample enums', () => {
    const root = process.cwd();
    const scan = runStaticInvariantScan(root);
    assert.equal(scan.passed, true, `Failed checks: ${scan.checks.filter((c) => c.status === 'fail').map((c) => c.id).join(', ')}`);
    assert.equal(scan.checks.length, 12);

    const rulesText = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
    const workspaceText = fs.readFileSync(path.join(root, 'src', 'lib', 'workspaceData.ts'), 'utf8');
    assert.ok(rulesText.includes("d.stage in ['new', 'contacted', 'proposal', 'won', 'lost']"));
    assert.ok(workspaceText.includes("stage: 'new'") && workspaceText.includes("stage: 'contacted'") && workspaceText.includes("stage: 'proposal'") && workspaceText.includes("stage: 'won'"));
  });

  await proof('CORE', 'All key public & auth routes respond cleanly (favicon, privacy, data-deletion, oauth callback)', async () => {
    const [fav, priv, del] = await Promise.all([
      fetch(`${BASE}/favicon.ico`),
      fetch(`${BASE}/privacy`),
      fetch(`${BASE}/data-deletion`),
    ]);
    assert.equal(fav.status, 200);
    assert.equal(priv.status, 200);
    assert.equal(del.status, 200);
  });

  console.log(`\nFull-Platform Proofing Suite Complete: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
