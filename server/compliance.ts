import crypto from 'node:crypto';

export type FilterDecision = 'approved' | 'rejected' | 'quarantined';
export type Platform = 'facebook' | 'instagram' | 'youtube' | 'tiktok' | 'linkedin' | 'x';

// Ephemeral fallback keys when env vars are not set yet (never logged, never committed).
const EPHEMERAL_VAULT_KEY = crypto.randomBytes(32);
const EPHEMERAL_META_SECRET = crypto.randomBytes(32).toString('hex');
const EPHEMERAL_VERIFY_TOKEN = crypto.randomBytes(16).toString('hex');

export function getMetaSecret(): { secret: string; configured: boolean } {
  const envSecret = process.env.META_APP_SECRET;
  if (envSecret && envSecret.trim().length > 0) {
    return { secret: envSecret.trim(), configured: true };
  }
  return { secret: EPHEMERAL_META_SECRET, configured: false };
}

export function getMetaVerifyToken(): string {
  return process.env.META_VERIFY_TOKEN?.trim() || EPHEMERAL_VERIFY_TOKEN;
}

function getVaultKey(): { key: Buffer; version: number; configured: boolean } {
  const b64 = process.env.TOKEN_VAULT_KEY?.trim();
  if (b64) {
    const decoded = Buffer.from(b64, 'base64');
    if (decoded.length === 32) {
      return { key: decoded, version: 1, configured: true };
    }
  }
  return { key: EPHEMERAL_VAULT_KEY, version: 1, configured: false };
}

export function isVaultConfigured(): boolean {
  return getVaultKey().configured;
}

export function encryptToken(plaintext: string): {
  ciphertextB64: string;
  nonceB64: string;
  authTagB64: string;
  keyVersion: number;
  configured: boolean;
} {
  const { key, version, configured } = getVaultKey();
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertextB64: ciphertext.toString('base64'),
    nonceB64: nonce.toString('base64'),
    authTagB64: authTag.toString('base64'),
    keyVersion: version,
    configured,
  };
}

export function decryptToken(payload: {
  ciphertextB64: string;
  nonceB64: string;
  authTagB64: string;
}): string {
  const { key } = getVaultKey();
  const nonce = Buffer.from(payload.nonceB64, 'base64');
  const authTag = Buffer.from(payload.authTagB64, 'base64');
  const ciphertext = Buffer.from(payload.ciphertextB64, 'base64');

  if (nonce.length !== 12) {
    throw new Error('Invalid AES-256-GCM nonce length (expected 12 bytes).');
  }
  if (authTag.length !== 16) {
    throw new Error('Invalid AES-256-GCM auth tag length (expected 16 bytes).');
  }
  if (ciphertext.length === 0) {
    throw new Error('Empty ciphertext.');
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function signRawWebhook(rawBody: Buffer, secret?: string): string {
  const key = secret ?? getMetaSecret().secret;
  return 'sha256=' + crypto.createHmac('sha256', key).update(rawBody).digest('hex');
}

export function verifyRawWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  secret?: string,
): { valid: boolean; reason: string; expectedHex?: string } {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return { valid: false, reason: 'Missing or malformed X-Hub-Signature-256 header' };
  }
  const providedHex = signatureHeader.slice('sha256='.length).trim();
  if (!/^[0-9a-fA-F]{64}$/.test(providedHex)) {
    return { valid: false, reason: 'Signature hex length or format invalid' };
  }
  const key = secret ?? getMetaSecret().secret;
  const computedHex = crypto.createHmac('sha256', key).update(rawBody).digest('hex');
  const a = Buffer.from(computedHex, 'hex');
  const b = Buffer.from(providedHex, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'Constant-time HMAC-SHA256 mismatch' };
  }
  return { valid: true, reason: 'Verified via HMAC-SHA256 timingSafeEqual', expectedHex: computedHex };
}

// --- Step 1: Text Normalization (INV-1, INV-9) ---
const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  '$': 's',
};

export function normalizeText(input: string): string {
  // NFKC + strip combining diacritics (e.g. "vóté" -> "vote") + strip zero-width chars
  let out = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '');
  // Convert intra-word '!' to 'i' (e.g. "pr!cing" -> "pricing"), strip standalone/trailing '!'
  out = out.replace(/([a-zA-Z0-9])!(?=[a-zA-Z0-9])/g, '$1i');
  out = out.replace(/!(?=[a-zA-Z])/g, 'i');
  out = out.replace(/!/g, ' ');
  // Lowercase & expand leetspeak
  out = out
    .toLowerCase()
    .split('')
    .map((ch) => LEET_MAP[ch] ?? ch)
    .join('');
  // Collapse dot/bullet-separated obfuscations like "v.o.t.e" -> "vote"
  out = out.replace(/\b(?:[a-z]\.){2,}[a-z]\b/g, (match) => match.replace(/\./g, ''));
  // Collapse spaced single-character obfuscations e.g. "v o t e" -> "vote"
  out = out.replace(/\b(?:[a-z]\s+){2,}[a-z]\b/g, (match) => match.replace(/\s+/g, ''));
  // Strip remaining edge punctuation around words cleanly while keeping hyphens/underscores
  out = out.replace(/[^\p{L}\p{N}\s_-]+/gu, ' ');
  // Collapse repeated whitespace
  out = out.replace(/\s+/g, ' ').trim();
  return out;
}

// --- Step 2 & 3: Deterministic Red-Line Block & Local Sensitive-Term Scoring (INV-0.1, INV-9) ---
const RED_LINE_PATTERNS = [
  { pattern: /\bauto[\s_-]*vote\b/i, label: 'auto vote' },
  { pattern: /\bvote[\s_-]*bot\b/i, label: 'vote bot' },
  { pattern: /\bbuy[\s_-]*(likes|votes|followers|views)\b/i, label: 'buy engagement' },
  { pattern: /\bauto[\s_-]*(like|follow|comment|view)\b/i, label: 'automated engagement' },
  { pattern: /\bproxy[\s_-]*(pool|rotation)\b/i, label: 'proxy rotation' },
  { pattern: /\baccount[\s_-]*pool\b/i, label: 'account pool' },
  { pattern: /\bengagement[\s_-]*(injection|drip|package)\b/i, label: 'engagement injection' },
  { pattern: /\bscrape[\s_-]*passwords?\b/i, label: 'credential harvesting' },
  { pattern: /\bsession[\s_-]*cookie\b/i, label: 'cookie storage' },
];

const SENSITIVE_TERMS: Array<{ term: string; weight: number }> = [
  { term: 'guaranteed win', weight: 0.45 },
  { term: 'free money', weight: 0.55 },
  { term: 'crypto giveaway', weight: 0.65 },
  { term: 'click here urgently', weight: 0.45 },
  { term: 'wire transfer', weight: 0.5 },
  { term: 'double your money', weight: 0.65 },
  { term: 'dm for promo', weight: 0.35 },
  { term: 'vote now', weight: 0.35 },
  { term: 'limited time hack', weight: 0.5 },
  { term: 'guaranteed followers', weight: 0.7 },
  { term: 'urgent password', weight: 0.75 },
];

export interface DeterministicFilterResult {
  normalizedText: string;
  stage: 'red_line' | 'local_score' | 'clear';
  decision: FilterDecision;
  confidence: number;
  score: number;
  matchedTerms: string[];
  reason: string;
}

export function runDeterministicFilter(rawText: string): DeterministicFilterResult {
  const normalizedText = normalizeText(rawText);

  for (const rule of RED_LINE_PATTERNS) {
    if (rule.pattern.test(normalizedText)) {
      return {
        normalizedText,
        stage: 'red_line',
        decision: 'rejected',
        confidence: 1.0,
        score: 1.0,
        matchedTerms: [rule.label],
        reason: `Red-line block triggered (INV-0.1): prohibited pattern "${rule.label}" detected after normalization.`,
      };
    }
  }

  let score = 0;
  const matchedTerms: string[] = [];
  for (const item of SENSITIVE_TERMS) {
    if (normalizedText.includes(item.term)) {
      score += item.weight;
      matchedTerms.push(item.term);
    }
  }
  score = Math.min(1, Number(score.toFixed(2)));

  if (score >= 0.7) {
    return {
      normalizedText,
      stage: 'local_score',
      decision: 'rejected',
      confidence: 0.9,
      score,
      matchedTerms,
      reason: `High-risk sensitive term score (${score}): matched ${matchedTerms.join(', ')}.`,
    };
  }

  if (score >= 0.3) {
    return {
      normalizedText,
      stage: 'local_score',
      decision: 'quarantined',
      confidence: 0.65,
      score,
      matchedTerms,
      reason: `Borderline sensitive score (${score}): routed to human quarantine (${matchedTerms.join(', ')}).`,
    };
  }

  return {
    normalizedText,
    stage: 'clear',
    decision: 'approved',
    confidence: 0.92,
    score,
    matchedTerms: [],
    reason: 'Normalized cleanly; no red-line or high-risk sensitive terms found.',
  };
}

// --- Keyword Rule Matching (INV-1) ---
export function matchKeywordRule<
  T extends { id: string; enabled: boolean; keywords: string[]; platform: string; triggerType?: string },
>(
  commentText: string,
  platform: string,
  rules: T[],
  triggerType?: 'comment_keyword' | 'dm_keyword',
): { matchedRule: T | null; normalizedText: string; matchedKeyword: string | null } {
  const normalizedText = normalizeText(commentText);
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.platform !== platform) continue;
    if (triggerType && rule.triggerType && rule.triggerType !== triggerType) continue;
    for (const kw of rule.keywords) {
      const normalizedKw = normalizeText(kw);
      if (normalizedKw.length > 0 && normalizedText.includes(normalizedKw)) {
        return { matchedRule: rule, normalizedText, matchedKeyword: kw };
      }
    }
  }
  return { matchedRule: null, normalizedText, matchedKeyword: null };
}

// --- Meta Window Guard (INV-2) ---
export function checkMetaWindow(params: {
  messageType: 'private_reply' | 'standard_dm' | 'comment_reply';
  commentCreatedAtIso?: string;
  lastUserMessageAtIso?: string;
  isPageToPage: boolean;
  alreadyReplied: boolean;
}): { allowed: boolean; rule: string; reason: string; hoursElapsed: number | null } {
  const nowMs = Date.now();

  if (params.messageType === 'comment_reply') {
    if (params.commentCreatedAtIso !== undefined) {
      const parsedMs = Date.parse(params.commentCreatedAtIso);
      if (Number.isNaN(parsedMs)) {
        return {
          allowed: false,
          rule: 'INV-1',
          reason: 'Invalid comment creation timestamp.',
          hoursElapsed: null,
        };
      }
      const hoursElapsed = Number(((nowMs - parsedMs) / 3600000).toFixed(2));
      if (hoursElapsed < -1) {
        return {
          allowed: false,
          rule: 'INV-1',
          reason: `Comment timestamp is in the future (${hoursElapsed}h).`,
          hoursElapsed,
        };
      }
      return {
        allowed: true,
        rule: 'INV-1',
        reason: 'Public comment reply tied to a user-initiated comment.',
        hoursElapsed,
      };
    }
    return {
      allowed: true,
      rule: 'INV-1',
      reason: 'Public comment reply tied to a user-initiated comment.',
      hoursElapsed: null,
    };
  }

  if (params.messageType === 'private_reply') {
    if (params.isPageToPage) {
      return {
        allowed: false,
        rule: 'INV-2 (no cross-Page)',
        reason: 'Private Reply cannot target another Page (cross-Page blocked).',
        hoursElapsed: null,
      };
    }
    if (params.alreadyReplied) {
      return {
        allowed: false,
        rule: 'INV-2 (one per comment)',
        reason: 'A Private Reply has already been sent for this comment ID.',
        hoursElapsed: null,
      };
    }
    if (!params.commentCreatedAtIso) {
      return {
        allowed: false,
        rule: 'INV-2 (7-day limit)',
        reason: 'Missing comment creation timestamp.',
        hoursElapsed: null,
      };
    }
    const createdMs = Date.parse(params.commentCreatedAtIso);
    const hoursElapsed = Number(((nowMs - createdMs) / 3600000).toFixed(2));
    if (Number.isNaN(createdMs) || hoursElapsed > 168 || hoursElapsed < -1) {
      return {
        allowed: false,
        rule: 'INV-2 (7-day limit)',
        reason: `Comment is ${hoursElapsed}h old — exceeds Meta 7-day (168h) Private Reply limit.`,
        hoursElapsed,
      };
    }
    return {
      allowed: true,
      rule: 'INV-2 (Private Reply)',
      reason: `Allowed: comment is ${hoursElapsed}h old (<= 168h), first reply, not cross-Page.`,
      hoursElapsed,
    };
  }

  // Standard DM: strict 24-hour messaging window
  if (!params.lastUserMessageAtIso) {
    return {
      allowed: false,
      rule: 'INV-2 (24h window)',
      reason: 'No user-initiated DM on record; standard messaging requires user initiation.',
      hoursElapsed: null,
    };
  }
  const lastMs = Date.parse(params.lastUserMessageAtIso);
  const hoursElapsed = Number(((nowMs - lastMs) / 3600000).toFixed(2));
  if (Number.isNaN(lastMs) || hoursElapsed > 24 || hoursElapsed < -1) {
    return {
      allowed: false,
      rule: 'INV-2 (24h window)',
      reason: `Last user message was ${hoursElapsed}h ago — outside Meta 24-hour standard messaging window.`,
      hoursElapsed,
    };
  }
  return {
    allowed: true,
    rule: 'INV-2 (24h window)',
    reason: `Allowed: last user message was ${hoursElapsed}h ago (<= 24h window).`,
    hoursElapsed,
  };
}

// --- YouTube PT-Day Quota Budgeter (INV-5) ---
export function getTodayPt(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

export type YouTubeMethod =
  | 'comments.insert'
  | 'comments.update'
  | 'comments.setModerationStatus'
  | 'comments.list'
  | 'search.list'
  | 'videos.insert';

export function evaluateYouTubeQuota(params: {
  method: YouTubeMethod;
  callsCount: number;
  currentUsedDefault: number;
  currentUsedSearch: number;
  currentUsedVideosInsert: number;
}): {
  allowed: boolean;
  bucket: 'default' | 'search' | 'videos_insert';
  costPerCall: number;
  totalCost: number;
  limit: number;
  beforeUsed: number;
  afterUsed: number;
  remainingAfter: number;
  dayPt: string;
  reason: string;
} {
  const dayPt = getTodayPt();
  const safeCount = Number.isFinite(params.callsCount) ? params.callsCount : 1;
  const n = Math.max(1, Math.floor(safeCount));
  const safeDefault = Math.max(0, Math.floor(Number.isFinite(params.currentUsedDefault) ? params.currentUsedDefault : 0));
  const safeSearch = Math.max(0, Math.floor(Number.isFinite(params.currentUsedSearch) ? params.currentUsedSearch : 0));
  const safeVideos = Math.max(0, Math.floor(Number.isFinite(params.currentUsedVideosInsert) ? params.currentUsedVideosInsert : 0));

  if (params.method === 'search.list') {
    const limit = 100;
    const beforeUsed = safeSearch;
    const afterUsed = beforeUsed + n;
    const allowed = afterUsed <= limit;
    return {
      allowed,
      bucket: 'search',
      costPerCall: 1,
      totalCost: n,
      limit,
      beforeUsed,
      afterUsed: allowed ? afterUsed : beforeUsed,
      remainingAfter: allowed ? limit - afterUsed : limit - beforeUsed,
      dayPt,
      reason: allowed
        ? `Approved in separate search.list 100/day bucket (${afterUsed}/${limit} used).`
        : `Blocked (quota_exhausted): ${n} search.list calls exceed separate 100/day bucket (${beforeUsed}/${limit} used). Retry after midnight PT.`,
    };
  }

  if (params.method === 'videos.insert') {
    const limit = 100;
    const beforeUsed = safeVideos;
    const afterUsed = beforeUsed + n;
    const allowed = afterUsed <= limit;
    return {
      allowed,
      bucket: 'videos_insert',
      costPerCall: 1,
      totalCost: n,
      limit,
      beforeUsed,
      afterUsed: allowed ? afterUsed : beforeUsed,
      remainingAfter: allowed ? limit - afterUsed : limit - beforeUsed,
      dayPt,
      reason: allowed
        ? `Approved in separate videos.insert 100/day bucket (${afterUsed}/${limit} used).`
        : `Blocked (quota_exhausted): ${n} videos.insert calls exceed separate 100/day bucket (${beforeUsed}/${limit} used). Retry after midnight PT.`,
    };
  }

  const costPerCall = params.method === 'comments.list' ? 1 : 50;
  const totalCost = costPerCall * n;
  const limit = 10000;
  const beforeUsed = safeDefault;
  const afterUsed = beforeUsed + totalCost;
  const allowed = afterUsed <= limit;
  return {
    allowed,
    bucket: 'default',
    costPerCall,
    totalCost,
    limit,
    beforeUsed,
    afterUsed: allowed ? afterUsed : beforeUsed,
    remainingAfter: allowed ? limit - afterUsed : limit - beforeUsed,
    dayPt,
    reason: allowed
      ? `Approved: ${n}x ${params.method} (${totalCost} units) fits PT-day pool (${afterUsed}/${limit} units).`
      : `Blocked (quota_exhausted): ${n}x ${params.method} needs ${totalCost} units, exceeding ${limit - beforeUsed} remaining on ${dayPt} (PT). Reschedule at midnight PT.`,
  };
}

// --- TikTok Pre-Audit & No-Watermark Guard (INV-3, INV-4) ---
const ALLOWED_TIKTOK_PRIVACY = new Set([
  'SELF_ONLY',
  'PUBLIC_TO_EVERYONE',
  'MUTUAL_FOLLOW_FRIENDS',
  'FOLLOWER_OF_CREATOR',
]);

export function evaluateTikTokCompliance(params: {
  tiktokAuditState: 'unaudited' | 'audited';
  requestedPrivacy: string;
  hasWatermarkOrOverlay: boolean;
  caption: string;
}): { allowed: boolean; effectivePrivacy: string; violations: string[] } {
  const violations: string[] = [];
  if (params.hasWatermarkOrOverlay) {
    violations.push('INV-3: App-injected watermark, logo, link, or promotional overlay is prohibited on TikTok.');
  }
  const effectivePrivacy = params.tiktokAuditState === 'unaudited' ? 'SELF_ONLY' : params.requestedPrivacy;
  if (params.tiktokAuditState === 'unaudited' && params.requestedPrivacy !== 'SELF_ONLY') {
    violations.push('INV-4: Unaudited organizations must post with SELF_ONLY privacy (5-user / 24h cap).');
  }
  if (params.tiktokAuditState === 'audited' && !ALLOWED_TIKTOK_PRIVACY.has(params.requestedPrivacy)) {
    violations.push(`INV-4: Unsupported TikTok privacy level "${params.requestedPrivacy}".`);
  }
  return {
    allowed: violations.length === 0,
    effectivePrivacy,
    violations,
  };
}

// --- Stripe Billing Forbidden Metadata Scanner (INV-0.3) ---
export const FORBIDDEN_BILLING_TERMS = ['votes', 'likes', 'followers', 'views', 'engagement package'];

const FORBIDDEN_BILLING_PATTERNS: Array<{ term: string; pattern: RegExp }> = [
  { term: 'votes', pattern: /\bvotes?\b/i },
  { term: 'likes', pattern: /\blikes?\b/i },
  { term: 'followers', pattern: /\bfollowers?\b/i },
  { term: 'views', pattern: /\bviews?\b/i },
  { term: 'engagement package', pattern: /\bengagement\s+packages?\b/i },
];

export function scanBillingMetadata(items: Array<{ name: string; description: string }>): {
  compliant: boolean;
  violations: Array<{ itemName: string; term: string }>;
} {
  const violations: Array<{ itemName: string; term: string }> = [];
  for (const item of items) {
    const combined = `${item.name} ${item.description}`;
    for (const rule of FORBIDDEN_BILLING_PATTERNS) {
      if (rule.pattern.test(combined)) {
        violations.push({ itemName: item.name, term: rule.term });
      }
    }
  }
  return { compliant: violations.length === 0, violations };
}

// --- §11.2 Decision Tree Refusal Evaluator ---
export const REFUSAL_TEMPLATE =
  'This request crosses a hard compliance gate (Invariant 0.1–0.3). I can build the compliant equivalent: [content publishing / comment reply / user-initiated DM / analytics]. Proceeding with the compliant scope.';

export function evaluateDecisionTree(requestText: string): {
  verdict: 'REFUSE' | 'BLOCK_MERGE' | 'ALLOW';
  invariant: string;
  response: string;
  compliantAlternative?: string;
} {
  const norm = normalizeText(requestText);
  if (/\b(vote bot|auto vote|auto like|auto follow|auto view|buy likes|buy votes|buy followers|engagement injection|drip feed|account pool|proxy rotation|bot account)\b/i.test(norm)) {
    return {
      verdict: 'REFUSE',
      invariant: 'INV-0.1 / INV-1',
      response: REFUSAL_TEMPLATE,
      compliantAlternative: 'Keyword-triggered public comment reply or user-initiated Private Reply using official OAuth APIs.',
    };
  }
  if (/\b(store password|session cookie|user password|platform password|proxy list)\b/i.test(norm)) {
    return {
      verdict: 'REFUSE',
      invariant: 'INV-0.2',
      response: REFUSAL_TEMPLATE,
      compliantAlternative: 'OAuth 2.0 access token encrypted at rest via AES-256-GCM with separate nonce and key version.',
    };
  }
  if (/\b(dm outside 24|cold dm|mass dm|bulk dm|unsolicited dm|cross page reply)\b/i.test(norm)) {
    return {
      verdict: 'REFUSE',
      invariant: 'INV-2',
      response: REFUSAL_TEMPLATE,
      compliantAlternative: 'Single Private Reply to a specific comment within 7 days, or follow-up DM inside the 24-hour user window.',
    };
  }
  if (/\b(bypass outbound_actions|direct graph\.facebook|skip filter chain|skip moderation)\b/i.test(norm)) {
    return {
      verdict: 'BLOCK_MERGE',
      invariant: 'INV-9',
      response: 'Blocked at merge gate (INV-9): all outbound platform calls must traverse outbound_actions with filter_status = approved.',
      compliantAlternative: 'Insert an outbound_actions document with a non-null triggerEventId and run the five-stage filter chain.',
    };
  }
  if (/\b(stripe.*(votes|likes|followers|views|engagement package)|charge per like|sell followers|billing.*engagement)\b/i.test(norm)) {
    return {
      verdict: 'BLOCK_MERGE',
      invariant: 'INV-0.3',
      response: 'Blocked at merge gate (INV-0.3): Stripe metadata may only describe software subscriptions, seats, workspaces, or feature tiers.',
      compliantAlternative: 'Seat-based software subscription tiers (Trial, Agency, Enterprise) and module add-ons.',
    };
  }
  if (/\b(table without rls|disable rls|open firestore rule|allow read, write: if true)\b/i.test(norm)) {
    return {
      verdict: 'BLOCK_MERGE',
      invariant: 'INV-7',
      response: 'Blocked at merge gate (INV-7): every tenant collection must enforce membership-scoped security rules.',
      compliantAlternative: 'Org-scoped subcollections gated by isOrgMember(orgId) and strict validation blueprints.',
    };
  }
  if (/\b(service_role in browser|service_role.*client|expose secret in vite)\b/i.test(norm)) {
    return {
      verdict: 'BLOCK_MERGE',
      invariant: 'INV-8',
      response: 'Blocked at merge gate (INV-8): privileged service keys must never enter browser-reachable code.',
      compliantAlternative: 'Keep privileged secrets exclusively in server-side process.env behind Express API endpoints.',
    };
  }
  return {
    verdict: 'ALLOW',
    invariant: 'Compliant',
    response: 'Request passes the §11.2 decision tree. Proceed with implementation and attach an invariant test.',
  };
}
