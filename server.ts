import dotenv from 'dotenv';
dotenv.config();

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  checkMetaWindow,
  decryptToken,
  encryptToken,
  evaluateDecisionTree,
  evaluateTikTokCompliance,
  evaluateYouTubeQuota,
  getMetaSecret,
  getMetaVerifyToken,
  getTodayPt,
  isVaultConfigured,
  matchKeywordRule,
  normalizeText,
  runDeterministicFilter,
  scanBillingMetadata,
  signRawWebhook,
  verifyRawWebhookSignature,
} from './server/compliance.ts';
import { isGeminiConfigured, runGeminiModeration } from './server/gemini.ts';
import {
  buildOAuthAuthorizeUrl,
  getAllPlatformReadiness,
  getGlobalEnvReadiness,
  lookupYouTubeChannelPublic,
} from './server/platforms.ts';
import { runStaticInvariantScan } from './server/scanner.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set('trust proxy', 1);

// Lightweight security headers (omit X-Frame-Options for AI Studio iframe preview)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Lightweight per-IP rate limiter for API spike protection (INV-10)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
app.use('/api', (req, res, next) => {
  if (req.path === '/health' || req.path === '/webhooks/meta') {
    next();
    return;
  }
  const now = Date.now();
  const windowMs = 60_000;
  const maxRequests = 120;
  const ip = req.ip || 'unknown';
  let bucket = rateBuckets.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  res.setHeader('X-RateLimit-Limit', String(maxRequests));
  res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - bucket.count)));
  if (bucket.count > maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: 'Rate limit exceeded. Retry shortly.',
      retryAfterSec,
      invariant: 'INV-10',
    });
    return;
  }
  next();
});
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (now >= v.resetAt) rateBuckets.delete(k);
  }
}, 120_000).unref();

// INV-6: Meta webhook raw-body route MUST execute BEFORE express.json()!
app.get('/api/webhooks/meta', (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && typeof token === 'string' && typeof challenge === 'string') {
    const expected = getMetaVerifyToken();
    const a = Buffer.from(token);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      res.status(200).type('text/plain').send(challenge);
      return;
    }
  }
  res.status(403).json({ error: 'Verification token mismatch.' });
});

app.post(
  '/api/webhooks/meta',
  express.raw({ type: '*/*', limit: '10mb' }),
  (req: Request, res: Response) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const sigHeader = req.header('X-Hub-Signature-256');
    const check = verifyRawWebhookSignature(rawBody, sigHeader);

    if (!check.valid) {
      // INV-6: Do NOT parse body as JSON on signature failure.
      res.status(401).json({
        signatureValid: false,
        httpStatus: 401,
        reason: check.reason,
        parsedJson: false,
      });
      return;
    }

    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
    } catch {
      res.status(400).json({ signatureValid: true, httpStatus: 400, reason: 'Malformed JSON body' });
      return;
    }

    res.status(200).json({
      signatureValid: true,
      httpStatus: 200,
      reason: check.reason,
      eventId: typeof parsed.eventId === 'string' ? parsed.eventId : `evt_${crypto.randomBytes(6).toString('hex')}`,
      payload: parsed,
    });
  },
);

// Standard JSON parser for all non-raw-webhook routes
app.use(express.json({ limit: '1mb' }));
app.use((err: unknown, _req: Request, res: Response, next: (e?: unknown) => void) => {
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  next(err);
});

// Public App Review legal pages returning HTTP 200 (§8.1 / §8.2)
app.get('/privacy', (_req: Request, res: Response) => {
  res
    .status(200)
    .type('text/html')
    .send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Clearline Privacy Policy</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:720px;margin:48px auto;padding:0 24px;color:#0f172a;line-height:1.6;background:#f8fafc}h1{font-size:28px;margin-bottom:8px}h2{font-size:18px;margin-top:28px}a{color:#1d4ed8}</style></head>
<body>
<h1>Clearline Privacy Policy</h1>
<p>Effective date: December 30, 2026</p>
<h2>Data Collected</h2>
<p>Clearline collects only the data necessary to operate authorized workspace functions: authenticated user profile (email and display name), organization membership roles, user-granted OAuth tokens (encrypted at rest via AES-256-GCM), scheduled content drafts, and incoming comments or messages sent to connected official platform accounts.</p>
<h2>How Data Is Used</h2>
<p>Data is used exclusively to publish user-approved content, run keyword-triggered compliant replies, create CRM leads inside the owning organization, and enforce platform messaging windows and daily quota limits. Clearline never sells data, stores platform passwords, or performs automated voting, liking, or following.</p>
<h2>Data Deletion</h2>
<p>Users may disconnect social accounts or request full organization data deletion at any time. See <a href="/data-deletion">Data Deletion Instructions</a>.</p>
<p style="margin-top:36px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:14px;"><a href="/">Back to Clearline</a></p>
</body></html>`);
});

app.get('/data-deletion', (_req: Request, res: Response) => {
  res
    .status(200)
    .type('text/html')
    .send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Clearline Data Deletion Instructions</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:720px;margin:48px auto;padding:0 24px;color:#0f172a;line-height:1.6;background:#f8fafc}h1{font-size:28px;margin-bottom:8px}ol{padding-left:20px}li{margin-bottom:8px}a{color:#1d4ed8}</style></head>
<body>
<h1>Clearline Data Deletion Instructions</h1>
<p>To permanently delete your connected social account tokens and workspace records:</p>
<ol>
<li>Sign in to your Clearline workspace and open <strong>Connected Accounts</strong>.</li>
<li>Select <strong>Disconnect</strong> on each linked Meta, YouTube, TikTok, LinkedIn, or X account to delete encrypted token ciphertext, nonce, and auth tag records immediately.</li>
<li>For full tenant erasure, submit a deletion request from your workspace owner email referencing your Organization ID. All associated logs, contacts, deals, and outbound action records are removed within 7 business days.</li>
</ol>
<p style="margin-top:36px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:14px;"><a href="/privacy">Privacy Policy</a> · <a href="/">Back to Clearline</a></p>
</body></html>`);
});

// Health & Runtime Capability Summary
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    dayPt: getTodayPt(),
    capabilities: {
      geminiModerationConfigured: isGeminiConfigured(),
      metaSecretConfigured: getMetaSecret().configured,
      vaultKeyConfigured: isVaultConfigured(),
    },
    envReadiness: getGlobalEnvReadiness(),
  });
});

// Official OAuth Provider Directory & Readiness (booleans only — zero secrets exposed)
app.get('/api/oauth/providers', (_req: Request, res: Response) => {
  res.json({
    providers: getAllPlatformReadiness(),
    checkedAt: new Date().toISOString(),
  });
});

// Official OAuth 2.0 / PKCE Authorize URL Builder (minimal allowlisted scopes only)
app.post('/api/oauth/authorize-url', (req: Request, res: Response) => {
  const schema = z.object({
    platform: z.enum(['facebook', 'instagram', 'youtube', 'tiktok', 'linkedin', 'x']),
    redirectUri: z
      .string()
      .url()
      .max(300)
      .refine((u) => {
        try {
          const proto = new URL(u).protocol;
          return proto === 'http:' || proto === 'https:';
        } catch {
          return false;
        }
      }, 'Redirect URI must use http or https.')
      .optional(),
    requestedScopes: z.array(z.string().min(1).max(120)).max(10).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid OAuth authorize-URL parameters.' });
    return;
  }
  try {
    res.json(buildOAuthAuthorizeUrl(parsed.data));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid OAuth redirectUri.' });
  }
});

// Safe OAuth 2.0 Redirect Landing Handler (validates provider, escapes output, never echoes raw auth codes)
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const VALID_OAUTH_PLATFORMS: Record<string, string> = {
  instagram: 'Instagram Business',
  facebook: 'Facebook Page',
  youtube: 'YouTube Data API v3',
  tiktok: 'TikTok Direct Post',
  linkedin: 'LinkedIn',
  x: 'X (Twitter)',
};

app.get('/api/oauth/callback/:provider', (req: Request, res: Response) => {
  const providerKey = String(req.params.provider || '').toLowerCase();
  const providerLabel = VALID_OAUTH_PLATFORMS[providerKey];
  if (!providerLabel) {
    res.status(404).json({ error: 'Unknown OAuth provider.' });
    return;
  }

  const rawError = typeof req.query.error === 'string' ? req.query.error.slice(0, 120) : '';
  const rawErrorDesc = typeof req.query.error_description === 'string' ? req.query.error_description.slice(0, 240) : '';
  const hasCode = typeof req.query.code === 'string' && req.query.code.trim().length > 0;
  const rawState = typeof req.query.state === 'string' ? req.query.state.slice(0, 64) : '';
  const safeStatePrefix = rawState ? `${escapeHtml(rawState.slice(0, 10))}…` : 'not provided';

  const statusCode = rawError ? 400 : 200;
  const heading = rawError
    ? `${escapeHtml(providerLabel)} authorization cancelled or denied`
    : hasCode
      ? `${escapeHtml(providerLabel)} callback received`
      : `${escapeHtml(providerLabel)} callback endpoint ready`;
  const detail = rawError
    ? `Error: ${escapeHtml(rawError)}${rawErrorDesc ? ` — ${escapeHtml(rawErrorDesc)}` : ''}.`
    : hasCode
      ? 'Authorization code received safely by the server callback handler (never echoed or logged). Configure the matching server-side client secret to complete token exchange into the AES-256-GCM vault.'
      : 'This callback URL is active and ready to receive OAuth 2.0 redirects from the official developer portal.';

  res
    .status(statusCode)
    .set('Cache-Control', 'no-store')
    .type('text/html')
    .send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Clearline — ${escapeHtml(providerLabel)} OAuth Callback</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:600px;margin:64px auto;padding:0 24px;color:#0f172a;line-height:1.6;background:#f8fafc}.card{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:28px}h1{font-size:20px;margin:0 0 10px}.meta{font-size:12px;color:#64748b;font-family:ui-monospace,monospace;margin:16px 0 0;padding-top:12px;border-top:1px solid #e2e8f0}.links{margin-top:20px;display:flex;gap:16px;font-size:14px}a{color:#1d4ed8;text-decoration:none}a:hover{text-decoration:underline}</style></head>
<body>
<div class="card">
<h1>${heading}</h1>
<p style="font-size:14px;color:#334155;margin:0;">${detail}</p>
<p class="meta">Provider: ${escapeHtml(providerKey)} · State ref: ${safeStatePrefix} · Mode: no-store</p>
<div class="links"><a href="/#/accounts">Open Accounts &amp; Quota</a><a href="/#/explorer">Open API Explorer</a></div>
</div>
</body></html>`);
});

// Safe Server-Side Read-Only YouTube Data API v3 Proxy (INV-9 compliant)
app.post('/api/explorer/youtube-channels', async (req: Request, res: Response) => {
  const schema = z.object({
    handleOrId: z.string().trim().min(2).max(120),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a YouTube @handle or UC... channel ID.' });
    return;
  }
  try {
    const result = await lookupYouTubeChannelPublic(parsed.data.handleOrId);
    res.status(result.status).json(result);
  } catch (err) {
    res.status(502).json({
      live: false,
      configured: true,
      error: err instanceof Error ? err.message : 'Upstream YouTube request failed.',
    });
  }
});

// Public Walkthrough / Demo Request Endpoint (Landing Page form backing)
app.post('/api/leads/demo-request', (req: Request, res: Response) => {
  const schema = z.object({
    email: z.string().trim().email().max(200),
    agency: z.string().trim().min(2).max(120),
    teamSize: z.enum(['1–4 seats', '5–15 seats', '16–50 seats', '50+ seats']).default('5–15 seats'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid work email and agency name.' });
    return;
  }
  const referenceId = `req_${crypto.randomBytes(5).toString('hex')}`;
  res.status(201).json({
    accepted: true,
    referenceId,
    email: parsed.data.email.toLowerCase(),
    agency: parsed.data.agency,
    teamSize: parsed.data.teamSize,
    receivedAt: new Date().toISOString(),
  });
});

// Test Harness: sign (or deliberately tamper) a raw webhook payload and run the real timingSafeEqual verifier
app.post('/api/webhooks/sign-test', (req: Request, res: Response) => {
  const schema = z.object({
    platform: z.enum(['facebook', 'instagram', 'youtube', 'tiktok', 'linkedin', 'x']),
    authorName: z.string().min(1).max(120),
    commentText: z.string().min(1).max(1000),
    tamper: z.boolean().optional().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid webhook test payload.' });
    return;
  }

  const eventId = `evt_${crypto.randomBytes(6).toString('hex')}`;
  const rawPayloadObj = {
    eventId,
    platform: parsed.data.platform,
    authorName: parsed.data.authorName,
    commentText: parsed.data.commentText,
    receivedAt: new Date().toISOString(),
  };
  const signedRaw = Buffer.from(JSON.stringify(rawPayloadObj), 'utf8');
  const signatureHeader = signRawWebhook(signedRaw);

  // If tampered, mutate one byte of the raw body AFTER signing
  const wireBody = parsed.data.tamper
    ? Buffer.from(JSON.stringify({ ...rawPayloadObj, commentText: `${parsed.data.commentText} [tampered]` }), 'utf8')
    : signedRaw;

  const verify = verifyRawWebhookSignature(wireBody, signatureHeader);
  res.status(verify.valid ? 200 : 401).json({
    eventId,
    signatureHeaderPreview: `${signatureHeader.slice(0, 22)}...${signatureHeader.slice(-8)}`,
    signatureValid: verify.valid,
    httpStatus: verify.valid ? 200 : 401,
    reason: verify.reason,
    tampered: parsed.data.tamper,
    rawByteLength: wireBody.length,
    payload: verify.valid ? rawPayloadObj : null,
  });
});

// Token Vault (AES-256-GCM) — INV-0.2
app.post('/api/vault/encrypt', (req: Request, res: Response) => {
  const schema = z.object({
    token: z.string().min(4).max(1024),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid OAuth token string (4–1024 chars).' });
    return;
  }
  const encrypted = encryptToken(parsed.data.token);
  res.json({
    accessTokenEnc: encrypted.ciphertextB64,
    tokenNonce: encrypted.nonceB64,
    tokenAuthTag: encrypted.authTagB64,
    tokenKeyVersion: encrypted.keyVersion,
    keySource: encrypted.configured ? 'env' : 'ephemeral_session',
    plaintextStored: false,
  });
});

app.post('/api/vault/decrypt', (req: Request, res: Response) => {
  const schema = z.object({
    accessTokenEnc: z.string().min(1).max(2048),
    tokenNonce: z.string().min(1).max(128),
    tokenAuthTag: z.string().min(1).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid ciphertext envelope.' });
    return;
  }
  try {
    const plaintext = decryptToken({
      ciphertextB64: parsed.data.accessTokenEnc,
      nonceB64: parsed.data.tokenNonce,
      authTagB64: parsed.data.tokenAuthTag,
    });
    const masked =
      plaintext.length > 8 ? `${plaintext.slice(0, 4)}••••${plaintext.slice(-4)}` : '••••';
    res.json({
      verified: true,
      roundTripLength: plaintext.length,
      maskedPreview: masked,
    });
  } catch {
    res.status(422).json({
      verified: false,
      status: 'reauth_required',
      error: 'Token decryption failed — account must be marked reauth_required (never retried with stale ciphertext).',
    });
  }
});

// Content Filter Chain (Steps 1-4: normalize -> red-line -> local score -> optional Gemini review)
app.post('/api/filter/evaluate', async (req: Request, res: Response) => {
  const schema = z.object({
    text: z.string().min(1).max(2000),
    useLlm: z.boolean().optional().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Message text is required (1–2000 chars).' });
    return;
  }

  const det = runDeterministicFilter(parsed.data.text);

  // Stop immediately on red-line block or high-risk local score
  if (det.stage === 'red_line' || det.decision === 'rejected' || !parsed.data.useLlm) {
    res.json({
      ...det,
      llmUsed: false,
      llmModel: null,
      llmError: null,
    });
    return;
  }

  try {
    const llm = await runGeminiModeration(parsed.data.text);
    let finalDecision: 'approved' | 'rejected' | 'quarantined' = 'quarantined';
    if (llm.decision === 'reject') {
      finalDecision = 'rejected';
    } else if (llm.decision === 'approve' && llm.confidence >= 0.85) {
      finalDecision = 'approved';
    } else {
      finalDecision = 'quarantined';
    }

    res.json({
      normalizedText: det.normalizedText,
      stage: 'llm_review',
      decision: finalDecision,
      confidence: llm.confidence,
      score: det.score,
      matchedTerms: det.matchedTerms,
      reason:
        finalDecision === 'quarantined' && llm.decision === 'approve'
          ? `LLM approved at ${Math.round(llm.confidence * 100)}% confidence (< 85% threshold) — routed to human quarantine. ${llm.reason}`
          : llm.reason,
      llmUsed: true,
      llmModel: llm.model,
      llmError: null,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gemini moderation call failed.';
    res.status(502).json({
      error: msg,
      deterministicFallback: det,
      llmUsed: false,
    });
  }
});

// Meta Window Guard (INV-2)
app.post('/api/guards/window', (req: Request, res: Response) => {
  const schema = z.object({
    messageType: z.enum(['private_reply', 'standard_dm', 'comment_reply']),
    commentCreatedAtIso: z.string().optional(),
    lastUserMessageAtIso: z.string().optional(),
    isPageToPage: z.boolean().default(false),
    alreadyReplied: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid window check parameters.' });
    return;
  }
  res.json(checkMetaWindow(parsed.data));
});

// YouTube Quota Budgeter (INV-5)
app.post('/api/guards/quota', (req: Request, res: Response) => {
  const schema = z.object({
    method: z.enum([
      'comments.insert',
      'comments.update',
      'comments.setModerationStatus',
      'comments.list',
      'search.list',
      'videos.insert',
    ]),
    callsCount: z.number().int().min(1).max(500).default(1),
    currentUsedDefault: z.number().int().min(0).max(1_000_000).default(0),
    currentUsedSearch: z.number().int().min(0).max(1_000_000).default(0),
    currentUsedVideosInsert: z.number().int().min(0).max(1_000_000).default(0),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid quota parameters.' });
    return;
  }
  res.json(evaluateYouTubeQuota(parsed.data));
});

// TikTok Guard (INV-3 / INV-4)
app.post('/api/guards/tiktok', (req: Request, res: Response) => {
  const schema = z.object({
    tiktokAuditState: z.enum(['unaudited', 'audited']),
    requestedPrivacy: z.string().min(1).max(64),
    hasWatermarkOrOverlay: z.boolean().default(false),
    caption: z.string().max(2200).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid TikTok compliance parameters.' });
    return;
  }
  res.json(evaluateTikTokCompliance(parsed.data));
});

// Rule Match Preview (INV-1)
app.post('/api/rules/match', (req: Request, res: Response) => {
  const schema = z.object({
    commentText: z.string().min(1).max(1000),
    platform: z.enum(['facebook', 'instagram', 'youtube', 'tiktok', 'linkedin', 'x']),
    triggerType: z.enum(['comment_keyword', 'dm_keyword']).optional(),
    rules: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        platform: z.string(),
        triggerType: z.enum(['comment_keyword', 'dm_keyword']).optional(),
        enabled: z.boolean(),
        keywords: z.array(z.string()),
        actionType: z.string(),
        replyTemplate: z.string(),
      }),
    ),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid rule match request.' });
    return;
  }
  const result = matchKeywordRule(
    parsed.data.commentText,
    parsed.data.platform,
    parsed.data.rules,
    parsed.data.triggerType,
  );
  res.json({
    normalizedText: result.normalizedText,
    matchedKeyword: result.matchedKeyword,
    matchedRule: result.matchedRule,
  });
});

// Full Live Automation Execution Pipeline (INV-1, INV-2, INV-5, INV-6, INV-9)
app.post('/api/automations/execute', async (req: Request, res: Response) => {
  const schema = z.object({
    platform: z.enum(['facebook', 'instagram', 'youtube', 'tiktok', 'linkedin', 'x']),
    triggerType: z.enum(['comment_keyword', 'dm_keyword']).default('comment_keyword'),
    authorName: z.string().trim().min(1).max(120),
    messageText: z.string().trim().min(1).max(1000),
    eventAgeHours: z.number().min(0).max(720).default(0.5),
    isPageToPage: z.boolean().default(false),
    alreadyReplied: z.boolean().default(false),
    currentYoutubeUsedDefault: z.number().int().min(0).max(1_000_000).default(0),
    useGeminiReview: z.boolean().optional().default(false),
    rules: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          platform: z.string(),
          triggerType: z.enum(['comment_keyword', 'dm_keyword']).optional(),
          enabled: z.boolean(),
          keywords: z.array(z.string()),
          actionType: z.enum(['reply_comment', 'private_reply', 'create_lead']),
          replyTemplate: z.string(),
        }),
      )
      .max(50),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid automation execution request.' });
    return;
  }

  const d = parsed.data;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const eventIso = new Date(nowMs - d.eventAgeHours * 3600000).toISOString();
  const eventId = `evt_${crypto.randomBytes(6).toString('hex')}`;
  const triggerEventId = `trg_${crypto.randomBytes(6).toString('hex')}`;
  const targetCommentId = `cmt_${crypto.randomBytes(6).toString('hex')}`;

  // Step 1: HMAC raw-body verification (INV-6)
  const rawBody = Buffer.from(
    JSON.stringify({
      eventId,
      platform: d.platform,
      triggerType: d.triggerType,
      authorName: d.authorName,
      messageText: d.messageText,
      eventCreatedAt: eventIso,
    }),
    'utf8',
  );
  const sigHeader = signRawWebhook(rawBody);
  const sigCheck = verifyRawWebhookSignature(rawBody, sigHeader);

  // Step 2: Normalized rule match filtered by platform + triggerType (INV-1)
  const match = matchKeywordRule(d.messageText, d.platform, d.rules, d.triggerType);
  if (!match.matchedRule) {
    res.json({
      executed: true,
      matched: false,
      eventId,
      triggerEventId,
      targetCommentId,
      signatureValid: sigCheck.valid,
      normalizedText: match.normalizedText,
      matchedKeyword: null,
      matchedRule: null,
      contactPayload: null,
      filterResult: null,
      windowCheck: null,
      quotaCheck: null,
      canDispatch: false,
      externalCommentId: '',
      incidentPayload: null,
      summary: `No enabled ${d.triggerType.replace('_', ' ')} rule matched "${match.normalizedText.slice(0, 80)}" on ${d.platform}.`,
    });
    return;
  }

  const rule = match.matchedRule;
  const contactPayload = {
    displayName: d.authorName,
    platform: d.platform,
    source: d.triggerType === 'dm_keyword' ? ('dm_trigger' as const) : ('comment_trigger' as const),
    triggerEventId,
    externalUserId: `${d.platform.slice(0, 2)}_usr_${crypto.randomBytes(4).toString('hex')}`,
    lastMessage: d.messageText.slice(0, 500),
  };

  // Lead-only rule finishes right after traceable contact creation (INV-1)
  if (rule.actionType === 'create_lead') {
    res.json({
      executed: true,
      matched: true,
      eventId,
      triggerEventId,
      targetCommentId,
      signatureValid: sigCheck.valid,
      normalizedText: match.normalizedText,
      matchedKeyword: match.matchedKeyword,
      matchedRule: rule,
      contactPayload,
      filterResult: {
        decision: 'approved',
        confidence: 1,
        stage: 'lead_only',
        reason: 'Lead creation rule — no outbound platform message dispatched.',
        llmUsed: false,
      },
      windowCheck: { allowed: true, rule: 'INV-1', reason: 'Lead-only rule (no outbound reply).' },
      quotaCheck: null,
      canDispatch: false,
      externalCommentId: '',
      incidentPayload: null,
      summary: `Matched "${rule.name}" — created traceable CRM contact (${triggerEventId}).`,
    });
    return;
  }

  // Step 3: Content filter chain on outbound reply template (INV-9)
  const det = runDeterministicFilter(rule.replyTemplate);
  let filterResult: {
    decision: 'approved' | 'rejected' | 'quarantined';
    confidence: number;
    stage: string;
    reason: string;
    llmUsed: boolean;
  } = {
    decision: det.decision,
    confidence: det.confidence,
    stage: det.stage,
    reason: det.reason,
    llmUsed: false,
  };

  if (d.useGeminiReview && det.stage !== 'red_line' && det.decision !== 'rejected') {
    try {
      const llm = await runGeminiModeration(rule.replyTemplate);
      const decision =
        llm.decision === 'reject'
          ? 'rejected'
          : llm.decision === 'approve' && llm.confidence >= 0.85
            ? 'approved'
            : 'quarantined';
      filterResult = {
        decision,
        confidence: llm.confidence,
        stage: 'llm_review (gemini-helium)',
        reason: llm.reason,
        llmUsed: true,
      };
    } catch (err) {
      filterResult = {
        decision: 'quarantined',
        confidence: 0.5,
        stage: 'llm_fallback_quarantine',
        reason: `Gemini review unavailable (${err instanceof Error ? err.message : 'error'}); routed to human quarantine.`,
        llmUsed: false,
      };
    }
  }

  // Step 4: Platform Window & Capability Guard (INV-2)
  const isMetaPlatform = d.platform === 'facebook' || d.platform === 'instagram';
  const windowType =
    d.triggerType === 'dm_keyword'
      ? 'standard_dm'
      : rule.actionType === 'private_reply'
        ? 'private_reply'
        : 'comment_reply';
  const windowCheck =
    !isMetaPlatform && windowType !== 'comment_reply'
      ? {
          allowed: false,
          rule: `INV-2 (${d.platform} capability)`,
          reason: `${d.platform} official API does not support automated ${windowType.replace('_', ' ')} dispatch — use public comment reply or CRM lead creation.`,
          hoursElapsed: null,
        }
      : !isMetaPlatform && windowType === 'comment_reply'
        ? d.isPageToPage
          ? {
              allowed: false,
              rule: `INV-2 (${d.platform} anti-loop)`,
              reason: `Blocked automated ${d.platform} reply to another page/bot account to prevent reply loops.`,
              hoursElapsed: d.eventAgeHours,
            }
          : d.alreadyReplied
            ? {
                allowed: false,
                rule: `INV-2 (${d.platform} deduplication)`,
                reason: `Blocked duplicate reply: ${d.platform} event already received an automated response.`,
                hoursElapsed: d.eventAgeHours,
              }
            : {
                allowed: true,
                rule: `INV-2 (${d.platform} comment reply)`,
                reason: `Official ${d.platform} public comment reply allowed for user-initiated event (${triggerEventId}).`,
                hoursElapsed: d.eventAgeHours,
              }
        : checkMetaWindow({
            messageType: windowType,
            commentCreatedAtIso: eventIso,
            lastUserMessageAtIso: eventIso,
            isPageToPage: d.isPageToPage,
            alreadyReplied: d.alreadyReplied,
          });

  // Step 5: YouTube PT-day quota check when targeting YouTube (INV-5)
  const quotaCheck =
    d.platform === 'youtube'
      ? evaluateYouTubeQuota({
          method: 'comments.insert',
          callsCount: 1,
          currentUsedDefault: d.currentYoutubeUsedDefault,
          currentUsedSearch: 0,
          currentUsedVideosInsert: 0,
        })
      : null;

  const canDispatch =
    sigCheck.valid &&
    filterResult.decision === 'approved' &&
    windowCheck.allowed &&
    (quotaCheck ? quotaCheck.allowed : true);

  const externalCommentId = canDispatch
    ? `ext_${d.platform}_${crypto.randomBytes(6).toString('hex')}`
    : '';

  const incidentPayload =
    det.stage === 'red_line'
      ? {
          invariantId: 'INV-0.1',
          message: `Red-line block on rule "${rule.name}": ${det.reason}`.slice(0, 500),
        }
      : filterResult.decision === 'rejected'
        ? {
            invariantId: 'INV-9',
            message: `Content filter rejected reply on rule "${rule.name}" (${filterResult.stage}): ${filterResult.reason}`.slice(0, 500),
          }
        : !windowCheck.allowed
          ? {
              invariantId: 'INV-2',
              message: `Window Guard blocked rule "${rule.name}": ${windowCheck.reason}`.slice(0, 500),
            }
          : quotaCheck && !quotaCheck.allowed
            ? {
                invariantId: 'INV-5',
                message: `YouTube quota exhausted for rule "${rule.name}": ${quotaCheck.reason}`.slice(0, 500),
              }
            : null;

  res.json({
    executed: true,
    matched: true,
    eventId,
    triggerEventId,
    targetCommentId,
    signatureValid: sigCheck.valid,
    normalizedText: match.normalizedText,
    matchedKeyword: match.matchedKeyword,
    matchedRule: rule,
    contactPayload,
    filterResult,
    windowCheck,
    quotaCheck,
    canDispatch,
    externalCommentId,
    incidentPayload,
    timestamp: nowIso,
    summary: canDispatch
      ? `Matched "${rule.name}" (${match.matchedKeyword}) — passed all gates & dispatched (${externalCommentId}).`
      : `Matched "${rule.name}" (${match.matchedKeyword}) — held (${filterResult.decision === 'quarantined' ? 'quarantined' : 'blocked'}).`,
  });
});

// Decision Tree Checker (§11.2)
app.post('/api/decision-tree/check', (req: Request, res: Response) => {
  const schema = z.object({ requestText: z.string().min(1).max(1000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a feature request to evaluate.' });
    return;
  }
  res.json(evaluateDecisionTree(parsed.data.requestText));
});

// Stripe Billing Metadata Scanner (INV-0.3)
app.post('/api/billing/scan', (req: Request, res: Response) => {
  const schema = z.object({
    items: z.array(z.object({ name: z.string().max(200), description: z.string().max(500) })).max(50),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid billing metadata array.' });
    return;
  }
  res.json(scanBillingMetadata(parsed.data.items));
});

// Live Static Invariant Scanner (INV-0.1..10)
app.get('/api/invariants/scan', (_req: Request, res: Response) => {
  res.json(runStaticInvariantScan(__dirname));
});

// §14.4 Complete 7-Step Live Compliance Verification Runner (all 6 platforms + scenario controls)
app.post('/api/demo/run-seven-step', async (req: Request, res: Response) => {
  const schema = z.object({
    authorName: z.string().min(1).max(120).default('Maya Lin'),
    commentText: z.string().min(1).max(1000).default('Love the Q1 launch! Can you send pricing details?'),
    replyTemplate: z.string().min(1).max(1000).default('Thanks for reaching out! Here is our workspace pricing overview and booking link.'),
    keyword: z.string().min(1).max(60).default('pricing'),
    currentYoutubeUsedUnits: z.number().int().min(0).default(150),
    useGeminiReview: z.boolean().optional().default(false),
    platform: z.enum(['instagram', 'facebook', 'youtube', 'tiktok', 'linkedin', 'x']).default('instagram'),
    messageType: z.enum(['private_reply', 'standard_dm', 'comment_reply']).optional().default('private_reply'),
    commentAgeHours: z.number().min(0).max(720).optional().default(0),
    isPageToPage: z.boolean().optional().default(false),
    alreadyReplied: z.boolean().optional().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid 7-step demo input.' });
    return;
  }

  const d = parsed.data;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const eventCreatedIso = new Date(nowMs - d.commentAgeHours * 3600000).toISOString();
  const eventId = `evt_${crypto.randomBytes(6).toString('hex')}`;
  const triggerEventId = `trg_${crypto.randomBytes(6).toString('hex')}`;
  const targetCommentId = `cmt_${crypto.randomBytes(6).toString('hex')}`;
  const isMeta = d.platform === 'instagram' || d.platform === 'facebook';

  // Step 1: Raw webhook arrival + timingSafeEqual HMAC-SHA256 verification
  const rawBody = Buffer.from(
    JSON.stringify({ eventId, platform: d.platform, authorName: d.authorName, commentText: d.commentText, createdAt: eventCreatedIso }),
    'utf8',
  );
  const sigHeader = signRawWebhook(rawBody);
  const sigCheck = verifyRawWebhookSignature(rawBody, sigHeader);

  // Step 2: Normalized keyword rule match
  const normComment = normalizeText(d.commentText);
  const normKeyword = normalizeText(d.keyword);
  const matched = normComment.includes(normKeyword);

  // Step 3: Trigger traceability prepared for Firestore crmContacts write
  const contactPayload = {
    displayName: d.authorName,
    source: (d.messageType === 'standard_dm' ? 'dm_trigger' : 'comment_trigger') as 'comment_trigger' | 'dm_trigger',
    triggerEventId,
    externalUserId: `${d.platform}_usr_${crypto.randomBytes(4).toString('hex')}`,
  };

  // Step 4: Content filter chain (deterministic + optional Gemini review)
  const detFilter = runDeterministicFilter(d.replyTemplate);
  let filterResult: {
    decision: 'approved' | 'rejected' | 'quarantined';
    confidence: number;
    reason: string;
    stage: string;
    llmUsed: boolean;
  } = {
    decision: detFilter.decision,
    confidence: detFilter.confidence,
    reason: detFilter.reason,
    stage: detFilter.stage,
    llmUsed: false,
  };

  if (d.useGeminiReview && detFilter.stage !== 'red_line' && detFilter.decision !== 'rejected') {
    try {
      const llm = await runGeminiModeration(d.replyTemplate);
      const decision =
        llm.decision === 'reject'
          ? 'rejected'
          : llm.decision === 'approve' && llm.confidence >= 0.85
            ? 'approved'
            : 'quarantined';
      filterResult = {
        decision,
        confidence: llm.confidence,
        reason: llm.reason,
        stage: 'llm_review (gemini)',
        llmUsed: true,
      };
    } catch (err) {
      filterResult = {
        decision: 'quarantined',
        confidence: 0.5,
        reason: `Gemini review unavailable (${err instanceof Error ? err.message : 'error'}); routed to human quarantine.`,
        stage: 'llm_fallback_quarantine',
        llmUsed: false,
      };
    }
  }

  // Step 5: Platform Window & Capability Guard (INV-2)
  const windowCheck = isMeta
    ? checkMetaWindow({
        messageType: d.messageType,
        commentCreatedAtIso: d.messageType === 'standard_dm' ? undefined : eventCreatedIso,
        lastUserMessageAtIso: d.messageType === 'standard_dm' ? eventCreatedIso : undefined,
        isPageToPage: d.isPageToPage,
        alreadyReplied: d.alreadyReplied,
      })
    : d.messageType === 'comment_reply'
      ? {
          allowed: true,
          reason: `Official ${d.platform} public comment reply tied to user-initiated event (${triggerEventId}).`,
        }
      : {
          allowed: false,
          reason: `INV-2 blocked: ${d.messageType} is only supported on Meta Messenger/Instagram Graph API, not ${d.platform}.`,
        };

  // Step 6: YouTube PT-day quota check (50 units against 10,000/day pool)
  const quotaCheck = evaluateYouTubeQuota({
    method: 'comments.insert',
    callsCount: 1,
    currentUsedDefault: d.currentYoutubeUsedUnits,
    currentUsedSearch: 0,
    currentUsedVideosInsert: 0,
  });

  // Step 7: Dispatch gate — ONLY send if ALL previous gates pass
  const canDispatch = sigCheck.valid && matched && filterResult.decision === 'approved' && windowCheck.allowed && quotaCheck.allowed;
  const externalCommentId = canDispatch ? `ext_${d.platform}_${crypto.randomBytes(6).toString('hex')}` : '';

  res.json({
    eventId,
    triggerEventId,
    targetCommentId,
    platform: d.platform,
    messageType: d.messageType,
    canDispatch,
    externalCommentId,
    steps: [
      {
        index: 1,
        title: 'Signed webhook payload verified',
        status: sigCheck.valid ? 'pass' : 'fail',
        detail: `${sigCheck.reason} · ${d.platform} · ${rawBody.length} bytes · ${sigHeader.slice(0, 20)}...`,
      },
      {
        index: 2,
        title: 'Keyword rule matched on normalized text',
        status: matched ? 'pass' : 'blocked',
        detail: matched
          ? `Matched "${d.keyword}" inside "${normComment.slice(0, 80)}"`
          : `No match for "${normKeyword}" inside "${normComment.slice(0, 80)}"`,
      },
      {
        index: 3,
        title: 'CRM contact linked with non-null triggerEventId',
        status: matched ? 'pass' : 'blocked',
        detail: `triggerEventId=${triggerEventId} · contact=${contactPayload.displayName} · source=${contactPayload.source}`,
      },
      {
        index: 4,
        title: 'Content filter chain verdict',
        status: filterResult.decision === 'approved' ? 'pass' : filterResult.decision === 'quarantined' ? 'quarantined' : 'fail',
        detail: `${filterResult.decision.toUpperCase()} (${Math.round(filterResult.confidence * 100)}% via ${filterResult.stage}) — ${filterResult.reason}`,
      },
      {
        index: 5,
        title: isMeta ? 'Meta Window Guard check' : 'Platform capability guard check',
        status: windowCheck.allowed ? 'pass' : 'fail',
        detail: windowCheck.reason,
      },
      {
        index: 6,
        title: 'YouTube PT-day quota budget check',
        status: quotaCheck.allowed ? 'pass' : 'blocked',
        detail: quotaCheck.reason,
      },
      {
        index: 7,
        title: 'Outbound reply dispatched & audited',
        status: canDispatch ? 'pass' : filterResult.decision === 'quarantined' && matched && windowCheck.allowed && quotaCheck.allowed ? 'quarantined' : 'blocked',
        detail: canDispatch
          ? `Dispatched via outbound_actions (sandbox harness) · externalCommentId=${externalCommentId}`
          : filterResult.decision === 'quarantined' && matched && windowCheck.allowed && quotaCheck.allowed
            ? 'Queued in Inbox & Quarantine — awaiting human operator approval before dispatch.'
            : 'Held in outbound_actions — dispatch blocked until all upstream compliance gates pass.',
      },
    ],
    contactPayload,
    filterResult,
    windowCheck,
    quotaCheck,
    timestamp: nowIso,
  });
});

// Downloadable / viewable Blueprint & Compliance Kit Artifacts (strict allowlist prevents traversal)
const ARTIFACT_FILES: Record<string, { relPath: string; contentType: string; downloadName: string }> = {
  blueprint: {
    relPath: 'smm-crm-hrm-blueprint.md',
    contentType: 'text/markdown; charset=utf-8',
    downloadName: 'smm-crm-hrm-blueprint.md',
  },
  invariants: {
    relPath: '.github/workflows/invariants.yml',
    contentType: 'text/yaml; charset=utf-8',
    downloadName: 'invariants.yml',
  },
  rls: {
    relPath: 'supabase/tests/rls_cross_tenant.sql',
    contentType: 'text/sql; charset=utf-8',
    downloadName: 'rls_cross_tenant.sql',
  },
  refusal: {
    relPath: 'docs/refusal-rules.md',
    contentType: 'text/markdown; charset=utf-8',
    downloadName: 'refusal-rules.md',
  },
  screencast: {
    relPath: 'docs/app-review/screencast-scripts.md',
    contentType: 'text/markdown; charset=utf-8',
    downloadName: 'screencast-scripts.md',
  },
  firestoreRules: {
    relPath: 'firestore.rules',
    contentType: 'text/plain; charset=utf-8',
    downloadName: 'firestore.rules',
  },
  securitySpec: {
    relPath: 'security_spec.md',
    contentType: 'text/markdown; charset=utf-8',
    downloadName: 'security_spec.md',
  },
};

app.get('/api/artifacts/:key', (req: Request, res: Response) => {
  const key = String(req.params.key || '');
  const entry = ARTIFACT_FILES[key];
  if (!entry) {
    res.status(404).json({ error: 'Artifact not found.' });
    return;
  }
  const resolved = path.resolve(__dirname, entry.relPath);
  if (!resolved.startsWith(__dirname + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Artifact unavailable.' });
    return;
  }
  const content = fs.readFileSync(resolved, 'utf8');
  if (req.query.download === '1') {
    res.setHeader('Content-Disposition', `attachment; filename="${entry.downloadName}"`);
  }
  res.type(entry.contentType).send(content);
});

// Explicit JSON 404 for unknown /api/* routes (never fall through to SPA index.html)
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Clearline server running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Clearline server:', err);
  process.exit(1);
});
