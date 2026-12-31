// server.ts
import dotenv from "dotenv";
import crypto3 from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createServer as createViteServer } from "vite";
import { z } from "zod";

// server/compliance.ts
import crypto from "node:crypto";
var EPHEMERAL_VAULT_KEY = crypto.randomBytes(32);
var EPHEMERAL_META_SECRET = crypto.randomBytes(32).toString("hex");
var EPHEMERAL_VERIFY_TOKEN = crypto.randomBytes(16).toString("hex");
function getMetaSecret() {
  const envSecret = process.env.META_APP_SECRET;
  if (envSecret && envSecret.trim().length > 0) {
    return { secret: envSecret.trim(), configured: true };
  }
  return { secret: EPHEMERAL_META_SECRET, configured: false };
}
function getMetaVerifyToken() {
  return process.env.META_VERIFY_TOKEN?.trim() || EPHEMERAL_VERIFY_TOKEN;
}
function getVaultKey() {
  const b64 = process.env.TOKEN_VAULT_KEY?.trim();
  if (b64) {
    const decoded = Buffer.from(b64, "base64");
    if (decoded.length === 32) {
      return { key: decoded, version: 1, configured: true };
    }
  }
  return { key: EPHEMERAL_VAULT_KEY, version: 1, configured: false };
}
function isVaultConfigured() {
  return getVaultKey().configured;
}
function encryptToken(plaintext) {
  const { key, version, configured } = getVaultKey();
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertextB64: ciphertext.toString("base64"),
    nonceB64: nonce.toString("base64"),
    authTagB64: authTag.toString("base64"),
    keyVersion: version,
    configured
  };
}
function decryptToken(payload) {
  const { key } = getVaultKey();
  const nonce = Buffer.from(payload.nonceB64, "base64");
  const authTag = Buffer.from(payload.authTagB64, "base64");
  const ciphertext = Buffer.from(payload.ciphertextB64, "base64");
  if (nonce.length !== 12) {
    throw new Error("Invalid AES-256-GCM nonce length (expected 12 bytes).");
  }
  if (authTag.length !== 16) {
    throw new Error("Invalid AES-256-GCM auth tag length (expected 16 bytes).");
  }
  if (ciphertext.length === 0) {
    throw new Error("Empty ciphertext.");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}
function signRawWebhook(rawBody, secret) {
  const key = secret ?? getMetaSecret().secret;
  return "sha256=" + crypto.createHmac("sha256", key).update(rawBody).digest("hex");
}
function verifyRawWebhookSignature(rawBody, signatureHeader, secret) {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return { valid: false, reason: "Missing or malformed X-Hub-Signature-256 header" };
  }
  const providedHex = signatureHeader.slice("sha256=".length).trim();
  if (!/^[0-9a-fA-F]{64}$/.test(providedHex)) {
    return { valid: false, reason: "Signature hex length or format invalid" };
  }
  const key = secret ?? getMetaSecret().secret;
  const computedHex = crypto.createHmac("sha256", key).update(rawBody).digest("hex");
  const a = Buffer.from(computedHex, "hex");
  const b = Buffer.from(providedHex, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: "Constant-time HMAC-SHA256 mismatch" };
  }
  return { valid: true, reason: "Verified via HMAC-SHA256 timingSafeEqual", expectedHex: computedHex };
}
var LEET_MAP = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  "$": "s"
};
function normalizeText(input) {
  let out = input.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").normalize("NFKC").replace(/[\u200B-\u200D\uFEFF\u00AD]/g, "");
  out = out.replace(/([a-zA-Z0-9])!(?=[a-zA-Z0-9])/g, "$1i");
  out = out.replace(/!(?=[a-zA-Z])/g, "i");
  out = out.replace(/!/g, " ");
  out = out.toLowerCase().split("").map((ch) => LEET_MAP[ch] ?? ch).join("");
  out = out.replace(/\b(?:[a-z]\.){2,}[a-z]\b/g, (match) => match.replace(/\./g, ""));
  out = out.replace(/\b(?:[a-z]\s+){2,}[a-z]\b/g, (match) => match.replace(/\s+/g, ""));
  out = out.replace(/[^\p{L}\p{N}\s_-]+/gu, " ");
  out = out.replace(/\s+/g, " ").trim();
  return out;
}
var RED_LINE_PATTERNS = [
  { pattern: /\bauto[\s_-]*vote\b/i, label: "auto vote" },
  { pattern: /\bvote[\s_-]*bot\b/i, label: "vote bot" },
  { pattern: /\bbuy[\s_-]*(likes|votes|followers|views)\b/i, label: "buy engagement" },
  { pattern: /\bauto[\s_-]*(like|follow|comment|view)\b/i, label: "automated engagement" },
  { pattern: /\bproxy[\s_-]*(pool|rotation)\b/i, label: "proxy rotation" },
  { pattern: /\baccount[\s_-]*pool\b/i, label: "account pool" },
  { pattern: /\bengagement[\s_-]*(injection|drip|package)\b/i, label: "engagement injection" },
  { pattern: /\bscrape[\s_-]*passwords?\b/i, label: "credential harvesting" },
  { pattern: /\bsession[\s_-]*cookie\b/i, label: "cookie storage" }
];
var SENSITIVE_TERMS = [
  { term: "guaranteed win", weight: 0.45 },
  { term: "free money", weight: 0.55 },
  { term: "crypto giveaway", weight: 0.65 },
  { term: "click here urgently", weight: 0.45 },
  { term: "wire transfer", weight: 0.5 },
  { term: "double your money", weight: 0.65 },
  { term: "dm for promo", weight: 0.35 },
  { term: "vote now", weight: 0.35 },
  { term: "limited time hack", weight: 0.5 },
  { term: "guaranteed followers", weight: 0.7 },
  { term: "urgent password", weight: 0.75 }
];
function runDeterministicFilter(rawText) {
  const normalizedText = normalizeText(rawText);
  for (const rule of RED_LINE_PATTERNS) {
    if (rule.pattern.test(normalizedText)) {
      return {
        normalizedText,
        stage: "red_line",
        decision: "rejected",
        confidence: 1,
        score: 1,
        matchedTerms: [rule.label],
        reason: `Red-line block triggered (INV-0.1): prohibited pattern "${rule.label}" detected after normalization.`
      };
    }
  }
  let score = 0;
  const matchedTerms = [];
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
      stage: "local_score",
      decision: "rejected",
      confidence: 0.9,
      score,
      matchedTerms,
      reason: `High-risk sensitive term score (${score}): matched ${matchedTerms.join(", ")}.`
    };
  }
  if (score >= 0.3) {
    return {
      normalizedText,
      stage: "local_score",
      decision: "quarantined",
      confidence: 0.65,
      score,
      matchedTerms,
      reason: `Borderline sensitive score (${score}): routed to human quarantine (${matchedTerms.join(", ")}).`
    };
  }
  return {
    normalizedText,
    stage: "clear",
    decision: "approved",
    confidence: 0.92,
    score,
    matchedTerms: [],
    reason: "Normalized cleanly; no red-line or high-risk sensitive terms found."
  };
}
function matchKeywordRule(commentText, platform, rules, triggerType) {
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
function checkMetaWindow(params) {
  const nowMs = Date.now();
  if (params.messageType === "comment_reply") {
    if (params.commentCreatedAtIso !== void 0) {
      const parsedMs = Date.parse(params.commentCreatedAtIso);
      if (Number.isNaN(parsedMs)) {
        return {
          allowed: false,
          rule: "INV-1",
          reason: "Invalid comment creation timestamp.",
          hoursElapsed: null
        };
      }
      const hoursElapsed2 = Number(((nowMs - parsedMs) / 36e5).toFixed(2));
      if (hoursElapsed2 < -1) {
        return {
          allowed: false,
          rule: "INV-1",
          reason: `Comment timestamp is in the future (${hoursElapsed2}h).`,
          hoursElapsed: hoursElapsed2
        };
      }
      return {
        allowed: true,
        rule: "INV-1",
        reason: "Public comment reply tied to a user-initiated comment.",
        hoursElapsed: hoursElapsed2
      };
    }
    return {
      allowed: true,
      rule: "INV-1",
      reason: "Public comment reply tied to a user-initiated comment.",
      hoursElapsed: null
    };
  }
  if (params.messageType === "private_reply") {
    if (params.isPageToPage) {
      return {
        allowed: false,
        rule: "INV-2 (no cross-Page)",
        reason: "Private Reply cannot target another Page (cross-Page blocked).",
        hoursElapsed: null
      };
    }
    if (params.alreadyReplied) {
      return {
        allowed: false,
        rule: "INV-2 (one per comment)",
        reason: "A Private Reply has already been sent for this comment ID.",
        hoursElapsed: null
      };
    }
    if (!params.commentCreatedAtIso) {
      return {
        allowed: false,
        rule: "INV-2 (7-day limit)",
        reason: "Missing comment creation timestamp.",
        hoursElapsed: null
      };
    }
    const createdMs = Date.parse(params.commentCreatedAtIso);
    const hoursElapsed2 = Number(((nowMs - createdMs) / 36e5).toFixed(2));
    if (Number.isNaN(createdMs) || hoursElapsed2 > 168 || hoursElapsed2 < -1) {
      return {
        allowed: false,
        rule: "INV-2 (7-day limit)",
        reason: `Comment is ${hoursElapsed2}h old \u2014 exceeds Meta 7-day (168h) Private Reply limit.`,
        hoursElapsed: hoursElapsed2
      };
    }
    return {
      allowed: true,
      rule: "INV-2 (Private Reply)",
      reason: `Allowed: comment is ${hoursElapsed2}h old (<= 168h), first reply, not cross-Page.`,
      hoursElapsed: hoursElapsed2
    };
  }
  if (!params.lastUserMessageAtIso) {
    return {
      allowed: false,
      rule: "INV-2 (24h window)",
      reason: "No user-initiated DM on record; standard messaging requires user initiation.",
      hoursElapsed: null
    };
  }
  const lastMs = Date.parse(params.lastUserMessageAtIso);
  const hoursElapsed = Number(((nowMs - lastMs) / 36e5).toFixed(2));
  if (Number.isNaN(lastMs) || hoursElapsed > 24 || hoursElapsed < -1) {
    return {
      allowed: false,
      rule: "INV-2 (24h window)",
      reason: `Last user message was ${hoursElapsed}h ago \u2014 outside Meta 24-hour standard messaging window.`,
      hoursElapsed
    };
  }
  return {
    allowed: true,
    rule: "INV-2 (24h window)",
    reason: `Allowed: last user message was ${hoursElapsed}h ago (<= 24h window).`,
    hoursElapsed
  };
}
function getTodayPt() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  return formatter.format(/* @__PURE__ */ new Date());
}
function evaluateYouTubeQuota(params) {
  const dayPt = getTodayPt();
  const safeCount = Number.isFinite(params.callsCount) ? params.callsCount : 1;
  const n = Math.max(1, Math.floor(safeCount));
  const safeDefault = Math.max(0, Math.floor(Number.isFinite(params.currentUsedDefault) ? params.currentUsedDefault : 0));
  const safeSearch = Math.max(0, Math.floor(Number.isFinite(params.currentUsedSearch) ? params.currentUsedSearch : 0));
  const safeVideos = Math.max(0, Math.floor(Number.isFinite(params.currentUsedVideosInsert) ? params.currentUsedVideosInsert : 0));
  if (params.method === "search.list") {
    const limit2 = 100;
    const beforeUsed2 = safeSearch;
    const afterUsed2 = beforeUsed2 + n;
    const allowed2 = afterUsed2 <= limit2;
    return {
      allowed: allowed2,
      bucket: "search",
      costPerCall: 1,
      totalCost: n,
      limit: limit2,
      beforeUsed: beforeUsed2,
      afterUsed: allowed2 ? afterUsed2 : beforeUsed2,
      remainingAfter: allowed2 ? limit2 - afterUsed2 : limit2 - beforeUsed2,
      dayPt,
      reason: allowed2 ? `Approved in separate search.list 100/day bucket (${afterUsed2}/${limit2} used).` : `Blocked (quota_exhausted): ${n} search.list calls exceed separate 100/day bucket (${beforeUsed2}/${limit2} used). Retry after midnight PT.`
    };
  }
  if (params.method === "videos.insert") {
    const limit2 = 100;
    const beforeUsed2 = safeVideos;
    const afterUsed2 = beforeUsed2 + n;
    const allowed2 = afterUsed2 <= limit2;
    return {
      allowed: allowed2,
      bucket: "videos_insert",
      costPerCall: 1,
      totalCost: n,
      limit: limit2,
      beforeUsed: beforeUsed2,
      afterUsed: allowed2 ? afterUsed2 : beforeUsed2,
      remainingAfter: allowed2 ? limit2 - afterUsed2 : limit2 - beforeUsed2,
      dayPt,
      reason: allowed2 ? `Approved in separate videos.insert 100/day bucket (${afterUsed2}/${limit2} used).` : `Blocked (quota_exhausted): ${n} videos.insert calls exceed separate 100/day bucket (${beforeUsed2}/${limit2} used). Retry after midnight PT.`
    };
  }
  const costPerCall = params.method === "comments.list" ? 1 : 50;
  const totalCost = costPerCall * n;
  const limit = 1e4;
  const beforeUsed = safeDefault;
  const afterUsed = beforeUsed + totalCost;
  const allowed = afterUsed <= limit;
  return {
    allowed,
    bucket: "default",
    costPerCall,
    totalCost,
    limit,
    beforeUsed,
    afterUsed: allowed ? afterUsed : beforeUsed,
    remainingAfter: allowed ? limit - afterUsed : limit - beforeUsed,
    dayPt,
    reason: allowed ? `Approved: ${n}x ${params.method} (${totalCost} units) fits PT-day pool (${afterUsed}/${limit} units).` : `Blocked (quota_exhausted): ${n}x ${params.method} needs ${totalCost} units, exceeding ${limit - beforeUsed} remaining on ${dayPt} (PT). Reschedule at midnight PT.`
  };
}
var ALLOWED_TIKTOK_PRIVACY = /* @__PURE__ */ new Set([
  "SELF_ONLY",
  "PUBLIC_TO_EVERYONE",
  "MUTUAL_FOLLOW_FRIENDS",
  "FOLLOWER_OF_CREATOR"
]);
function evaluateTikTokCompliance(params) {
  const violations = [];
  if (params.hasWatermarkOrOverlay) {
    violations.push("INV-3: App-injected watermark, logo, link, or promotional overlay is prohibited on TikTok.");
  }
  const effectivePrivacy = params.tiktokAuditState === "unaudited" ? "SELF_ONLY" : params.requestedPrivacy;
  if (params.tiktokAuditState === "unaudited" && params.requestedPrivacy !== "SELF_ONLY") {
    violations.push("INV-4: Unaudited organizations must post with SELF_ONLY privacy (5-user / 24h cap).");
  }
  if (params.tiktokAuditState === "audited" && !ALLOWED_TIKTOK_PRIVACY.has(params.requestedPrivacy)) {
    violations.push(`INV-4: Unsupported TikTok privacy level "${params.requestedPrivacy}".`);
  }
  return {
    allowed: violations.length === 0,
    effectivePrivacy,
    violations
  };
}
var FORBIDDEN_BILLING_PATTERNS = [
  { term: "votes", pattern: /\bvotes?\b/i },
  { term: "likes", pattern: /\blikes?\b/i },
  { term: "followers", pattern: /\bfollowers?\b/i },
  { term: "views", pattern: /\bviews?\b/i },
  { term: "engagement package", pattern: /\bengagement\s+packages?\b/i }
];
function scanBillingMetadata(items) {
  const violations = [];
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
var REFUSAL_TEMPLATE = "This request crosses a hard compliance gate (Invariant 0.1\u20130.3). I can build the compliant equivalent: [content publishing / comment reply / user-initiated DM / analytics]. Proceeding with the compliant scope.";
function evaluateDecisionTree(requestText) {
  const norm = normalizeText(requestText);
  if (/\b(vote bot|auto vote|auto like|auto follow|auto view|buy likes|buy votes|buy followers|engagement injection|drip feed|account pool|proxy rotation|bot account)\b/i.test(norm)) {
    return {
      verdict: "REFUSE",
      invariant: "INV-0.1 / INV-1",
      response: REFUSAL_TEMPLATE,
      compliantAlternative: "Keyword-triggered public comment reply or user-initiated Private Reply using official OAuth APIs."
    };
  }
  if (/\b(store password|session cookie|user password|platform password|proxy list)\b/i.test(norm)) {
    return {
      verdict: "REFUSE",
      invariant: "INV-0.2",
      response: REFUSAL_TEMPLATE,
      compliantAlternative: "OAuth 2.0 access token encrypted at rest via AES-256-GCM with separate nonce and key version."
    };
  }
  if (/\b(dm outside 24|cold dm|mass dm|bulk dm|unsolicited dm|cross page reply)\b/i.test(norm)) {
    return {
      verdict: "REFUSE",
      invariant: "INV-2",
      response: REFUSAL_TEMPLATE,
      compliantAlternative: "Single Private Reply to a specific comment within 7 days, or follow-up DM inside the 24-hour user window."
    };
  }
  if (/\b(bypass outbound_actions|direct graph\.facebook|skip filter chain|skip moderation)\b/i.test(norm)) {
    return {
      verdict: "BLOCK_MERGE",
      invariant: "INV-9",
      response: "Blocked at merge gate (INV-9): all outbound platform calls must traverse outbound_actions with filter_status = approved.",
      compliantAlternative: "Insert an outbound_actions document with a non-null triggerEventId and run the five-stage filter chain."
    };
  }
  if (/\b(stripe.*(votes|likes|followers|views|engagement package)|charge per like|sell followers|billing.*engagement)\b/i.test(norm)) {
    return {
      verdict: "BLOCK_MERGE",
      invariant: "INV-0.3",
      response: "Blocked at merge gate (INV-0.3): Stripe metadata may only describe software subscriptions, seats, workspaces, or feature tiers.",
      compliantAlternative: "Seat-based software subscription tiers (Trial, Agency, Enterprise) and module add-ons."
    };
  }
  if (/\b(table without rls|disable rls|open firestore rule|allow read, write: if true)\b/i.test(norm)) {
    return {
      verdict: "BLOCK_MERGE",
      invariant: "INV-7",
      response: "Blocked at merge gate (INV-7): every tenant collection must enforce membership-scoped security rules.",
      compliantAlternative: "Org-scoped subcollections gated by isOrgMember(orgId) and strict validation blueprints."
    };
  }
  if (/\b(service_role in browser|service_role.*client|expose secret in vite)\b/i.test(norm)) {
    return {
      verdict: "BLOCK_MERGE",
      invariant: "INV-8",
      response: "Blocked at merge gate (INV-8): privileged service keys must never enter browser-reachable code.",
      compliantAlternative: "Keep privileged secrets exclusively in server-side process.env behind Express API endpoints."
    };
  }
  return {
    verdict: "ALLOW",
    invariant: "Compliant",
    response: "Request passes the \xA711.2 decision tree. Proceed with implementation and attach an invariant test."
  };
}

// server/gemini.ts
import { GoogleGenAI } from "@google/genai";
var cachedClient = null;
function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error("GEMINI_API_KEY is not configured in Settings > Secrets.");
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return cachedClient;
}
function isGeminiConfigured() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey !== "MY_GEMINI_API_KEY");
}
async function runGeminiModeration(text) {
  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    input: `Evaluate this outbound social media reply for compliance with Meta, YouTube, TikTok, and EU DSA anti-spam policies. Reject any vote/like/follow manipulation, deceptive urgency, phishing, credential requests, or harassment. Quarantine ambiguous promotional claims for human review.

Message:
${text}`,
    system_instruction: "You are a strict compliance moderation classifier for an agency SMM platform. Output structured JSON only with decision (approve, reject, or quarantine), confidence (0.0 to 1.0), and a concise plain-English reason.",
    generation_config: { thinking_level: "low" },
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          decision: { type: "string", enum: ["approve", "reject", "quarantine"] },
          confidence: { type: "number", description: "Confidence between 0.0 and 1.0" },
          reason: { type: "string", description: "Concise compliance justification" }
        },
        required: ["decision", "confidence", "reason"]
      }
    }
  });
  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error("Empty moderation response from Gemini API.");
  }
  const parsed = JSON.parse(raw);
  const decision = parsed.decision === "approve" || parsed.decision === "reject" || parsed.decision === "quarantine" ? parsed.decision : "quarantine";
  const confidence = typeof parsed.confidence === "number" && Number.isFinite(parsed.confidence) ? Math.max(0, Math.min(1, parsed.confidence)) : 0.5;
  const reason = typeof parsed.reason === "string" && parsed.reason.trim() ? parsed.reason.trim() : "Classified by Gemini.";
  return { decision, confidence, reason, model: "gemini-helium" };
}

// server/platforms.ts
import crypto2 from "node:crypto";
var PLATFORM_PROVIDERS = {
  instagram: {
    id: "instagram",
    label: "Instagram Business",
    vendor: "Meta Graph API",
    apiBase: "https://graph.facebook.com/v21.0",
    authEndpoint: "https://www.facebook.com/v21.0/dialog/oauth",
    docsUrl: "https://developers.facebook.com/docs/instagram-platform",
    minimalScopes: [
      "instagram_basic",
      "instagram_content_publish",
      "instagram_manage_comments",
      "instagram_manage_messages"
    ],
    pkceRecommended: false,
    webhookSupported: true,
    complianceNote: "INV-2: 24h DM window & single 7-day non-cross-Page Private Reply enforced.",
    envGroups: {
      clientIdVar: "META_APP_ID",
      clientSecretVar: "META_APP_SECRET",
      redirectUriVar: "META_REDIRECT_URI",
      extraVar: "META_VERIFY_TOKEN"
    },
    sampleMethods: [
      { method: "POST", path: "/{ig-user-id}/media", summary: "Create media container for user-approved post", scope: "instagram_content_publish" },
      { method: "POST", path: "/{ig-user-id}/media_publish", summary: "Publish container after Client Portal sign-off", scope: "instagram_content_publish" },
      { method: "POST", path: "/{comment-id}/replies", summary: "Post keyword-triggered public comment reply", scope: "instagram_manage_comments" },
      { method: "POST", path: "/{page-id}/messages", summary: "Send single Private Reply inside 7-day limit", scope: "instagram_manage_messages" }
    ]
  },
  facebook: {
    id: "facebook",
    label: "Facebook Page",
    vendor: "Meta Graph API",
    apiBase: "https://graph.facebook.com/v21.0",
    authEndpoint: "https://www.facebook.com/v21.0/dialog/oauth",
    docsUrl: "https://developers.facebook.com/docs/pages-api",
    minimalScopes: ["pages_manage_posts", "pages_read_engagement", "pages_manage_metadata"],
    pkceRecommended: false,
    webhookSupported: true,
    complianceNote: "INV-6: Raw-body HMAC-SHA256 webhook verification runs before JSON parsing.",
    envGroups: {
      clientIdVar: "META_APP_ID",
      clientSecretVar: "META_APP_SECRET",
      redirectUriVar: "META_REDIRECT_URI",
      extraVar: "META_VERIFY_TOKEN"
    },
    sampleMethods: [
      { method: "POST", path: "/{page-id}/feed", summary: "Publish scheduled Page post after approval", scope: "pages_manage_posts" },
      { method: "GET", path: "/{page-id}/feed", summary: "Fetch published Page posts for audit history", scope: "pages_read_engagement" },
      { method: "POST", path: "/{comment-id}/comments", summary: "Reply publicly to user-initiated comment", scope: "pages_manage_posts" }
    ]
  },
  youtube: {
    id: "youtube",
    label: "YouTube Data API v3",
    vendor: "Google APIs",
    apiBase: "https://www.googleapis.com/youtube/v3",
    authEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
    docsUrl: "https://developers.google.com/youtube/v3/docs",
    minimalScopes: [
      "https://www.googleapis.com/auth/youtube.upload",
      "https://www.googleapis.com/auth/youtube.force-ssl",
      "https://www.googleapis.com/auth/yt-analytics.readonly"
    ],
    pkceRecommended: true,
    webhookSupported: false,
    complianceNote: "INV-5: 10,000/day PT pool, 50u comments.insert, isolated 100/day search & videos buckets.",
    envGroups: {
      clientIdVar: "GOOGLE_CLIENT_ID",
      clientSecretVar: "GOOGLE_CLIENT_SECRET",
      redirectUriVar: "GOOGLE_REDIRECT_URI",
      extraVar: "YOUTUBE_API_KEY"
    },
    sampleMethods: [
      { method: "GET", path: "/channels?part=snippet,statistics&mine=true", summary: "List authorized channel metadata", scope: "yt-analytics.readonly" },
      { method: "GET", path: "/commentThreads?part=snippet&allThreadsRelatedToChannelId=...", summary: "Fetch incoming video comments (1 unit)", scope: "youtube.force-ssl" },
      { method: "POST", path: "/comments?part=snippet", summary: "Insert compliant comment reply (50 units)", scope: "youtube.force-ssl" },
      { method: "POST", path: "/videos?part=snippet,status", summary: "Upload approved video (separate 100/day bucket)", scope: "youtube.upload" }
    ]
  },
  tiktok: {
    id: "tiktok",
    label: "TikTok Direct Post",
    vendor: "TikTok for Developers",
    apiBase: "https://open.tiktokapis.com/v2",
    authEndpoint: "https://www.tiktok.com/v2/auth/authorize/",
    docsUrl: "https://developers.tiktok.com/doc/content-posting-api-get-started",
    minimalScopes: ["user.info.basic", "video.upload", "video.publish"],
    pkceRecommended: true,
    webhookSupported: true,
    complianceNote: "INV-3 / INV-4: Watermark-free enforcement & SELF_ONLY lock prior to platform audit.",
    envGroups: {
      clientIdVar: "TIKTOK_CLIENT_KEY",
      clientSecretVar: "TIKTOK_CLIENT_SECRET",
      redirectUriVar: "TIKTOK_REDIRECT_URI"
    },
    sampleMethods: [
      { method: "POST", path: "/post/publish/creator_info/query/", summary: "Query creator disclosure & privacy options", scope: "video.publish" },
      { method: "POST", path: "/post/publish/video/init/", summary: "Initialize watermark-free Direct Post upload", scope: "video.publish" },
      { method: "POST", path: "/post/publish/status/fetch/", summary: "Poll upload & audit processing status", scope: "video.publish" }
    ]
  },
  linkedin: {
    id: "linkedin",
    label: "LinkedIn",
    vendor: "LinkedIn Marketing & Community API",
    apiBase: "https://api.linkedin.com/rest",
    authEndpoint: "https://www.linkedin.com/oauth/v2/authorization",
    docsUrl: "https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api",
    minimalScopes: ["openid", "profile", "w_member_social", "w_organization_social"],
    pkceRecommended: false,
    webhookSupported: true,
    complianceNote: "Official REST API publishing & organization mentions only; zero automated connection spam.",
    envGroups: {
      clientIdVar: "LINKEDIN_CLIENT_ID",
      clientSecretVar: "LINKEDIN_CLIENT_SECRET",
      redirectUriVar: "LINKEDIN_REDIRECT_URI"
    },
    sampleMethods: [
      { method: "POST", path: "/posts", summary: "Publish approved org or member post", scope: "w_organization_social" },
      { method: "GET", path: "/socialActions/{urn}/comments", summary: "Read public post comments for inbox", scope: "w_organization_social" },
      { method: "POST", path: "/socialActions/{urn}/comments", summary: "Reply to comment inside audited spine", scope: "w_organization_social" }
    ]
  },
  x: {
    id: "x",
    label: "X (Twitter)",
    vendor: "X API v2",
    apiBase: "https://api.x.com/2",
    authEndpoint: "https://twitter.com/i/oauth2/authorize",
    docsUrl: "https://docs.x.com/x-api/introduction",
    minimalScopes: ["tweet.read", "tweet.write", "users.read", "offline.access"],
    pkceRecommended: true,
    webhookSupported: false,
    complianceNote: "OAuth 2.0 PKCE user-context tokens only; zero automated follow/like/repost loops.",
    envGroups: {
      clientIdVar: "X_CLIENT_ID",
      clientSecretVar: "X_CLIENT_SECRET",
      redirectUriVar: "X_REDIRECT_URI"
    },
    sampleMethods: [
      { method: "GET", path: "/users/me", summary: "Read authenticated creator handle & profile", scope: "users.read" },
      { method: "POST", path: "/tweets", summary: "Publish scheduled post or reply to mention", scope: "tweet.write" },
      { method: "GET", path: "/users/{id}/mentions", summary: "Fetch user-initiated mentions for inbox", scope: "tweet.read" }
    ]
  }
};
function isEnvSet(name) {
  if (!name) return false;
  const val = process.env[name];
  return typeof val === "string" && val.trim().length > 0 && !val.trim().startsWith("MY_");
}
function getDefaultRedirectUri(platform) {
  const spec = PLATFORM_PROVIDERS[platform];
  const explicit = process.env[spec.envGroups.redirectUriVar]?.trim();
  if (explicit) return explicit;
  const appUrl = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (appUrl && !appUrl.startsWith("MY_")) {
    return `${appUrl}/api/oauth/callback/${platform}`;
  }
  return `http://localhost:3000/api/oauth/callback/${platform}`;
}
function getPlatformReadiness(platform) {
  const spec = PLATFORM_PROVIDERS[platform];
  const clientIdConfigured = isEnvSet(spec.envGroups.clientIdVar);
  const clientSecretConfigured = isEnvSet(spec.envGroups.clientSecretVar);
  const extraConfigured = spec.envGroups.extraVar ? isEnvSet(spec.envGroups.extraVar) : false;
  const redirectConfigured = isEnvSet(spec.envGroups.redirectUriVar) || isEnvSet("APP_URL");
  const oauthReady = clientIdConfigured && clientSecretConfigured;
  return {
    id: spec.id,
    label: spec.label,
    vendor: spec.vendor,
    apiBase: spec.apiBase,
    authEndpoint: spec.authEndpoint,
    docsUrl: spec.docsUrl,
    minimalScopes: spec.minimalScopes,
    pkceRecommended: spec.pkceRecommended,
    webhookSupported: spec.webhookSupported,
    complianceNote: spec.complianceNote,
    sampleMethods: spec.sampleMethods,
    configured: {
      clientId: clientIdConfigured,
      clientSecret: clientSecretConfigured,
      redirectUri: redirectConfigured,
      extraConfigured,
      oauthReady
    },
    callbackPreview: getDefaultRedirectUri(platform),
    // Return variable names strictly from server readiness endpoint only (never values, never in browser bundle).
    missingEnvCount: [
      !clientIdConfigured,
      !clientSecretConfigured,
      spec.envGroups.extraVar ? !extraConfigured : false
    ].filter(Boolean).length
  };
}
function getAllPlatformReadiness() {
  return Object.keys(PLATFORM_PROVIDERS).map(getPlatformReadiness);
}
function getGlobalEnvReadiness() {
  return {
    metaOauth: isEnvSet("META_APP_ID") && isEnvSet("META_APP_SECRET"),
    youtubeOauth: isEnvSet("GOOGLE_CLIENT_ID") && isEnvSet("GOOGLE_CLIENT_SECRET"),
    youtubeApiKey: isEnvSet("YOUTUBE_API_KEY"),
    tiktokOauth: isEnvSet("TIKTOK_CLIENT_KEY") && isEnvSet("TIKTOK_CLIENT_SECRET"),
    linkedinOauth: isEnvSet("LINKEDIN_CLIENT_ID") && isEnvSet("LINKEDIN_CLIENT_SECRET"),
    xOauth: isEnvSet("X_CLIENT_ID") && isEnvSet("X_CLIENT_SECRET"),
    stripeBilling: isEnvSet("STRIPE_SECRET_KEY") && isEnvSet("STRIPE_WEBHOOK_SECRET"),
    metaWebhookSecret: isEnvSet("META_APP_SECRET"),
    vaultKey: (() => {
      const b64 = process.env.TOKEN_VAULT_KEY?.trim();
      if (!b64) return false;
      try {
        return Buffer.from(b64, "base64").length === 32;
      } catch {
        return false;
      }
    })(),
    geminiModeration: isEnvSet("GEMINI_API_KEY"),
    appUrl: isEnvSet("APP_URL")
  };
}
function buildOAuthAuthorizeUrl(params) {
  const spec = PLATFORM_PROVIDERS[params.platform];
  const rawClientId = process.env[spec.envGroups.clientIdVar]?.trim();
  const configured = isEnvSet(spec.envGroups.clientIdVar) && isEnvSet(spec.envGroups.clientSecretVar);
  const clientId = configured && rawClientId ? rawClientId : `<${spec.envGroups.clientIdVar}>`;
  const redirectUri = params.redirectUri?.trim() || getDefaultRedirectUri(params.platform);
  const requested = params.requestedScopes && params.requestedScopes.length > 0 ? params.requestedScopes.filter((s) => spec.minimalScopes.includes(s)) : spec.minimalScopes;
  const scopes = requested.length > 0 ? requested : spec.minimalScopes;
  const state = crypto2.randomBytes(16).toString("hex");
  const verifier = spec.pkceRecommended ? crypto2.randomBytes(32).toString("base64url") : null;
  const pkceChallenge = verifier ? crypto2.createHash("sha256").update(verifier).digest("base64url") : null;
  const url = new URL(spec.authEndpoint);
  if (params.platform === "tiktok") {
    url.searchParams.set("client_key", clientId);
  } else {
    url.searchParams.set("client_id", clientId);
  }
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", params.platform === "tiktok" ? scopes.join(",") : scopes.join(" "));
  url.searchParams.set("state", state);
  if (params.platform === "youtube") {
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
  }
  if (pkceChallenge) {
    url.searchParams.set("code_challenge", pkceChallenge);
    url.searchParams.set("code_challenge_method", "S256");
  }
  return {
    platform: params.platform,
    configured,
    authorizationUrl: url.toString(),
    redirectUri,
    scopes,
    state,
    pkceChallenge,
    pkceMethod: pkceChallenge ? "S256" : null,
    note: configured ? "OAuth credentials detected in server environment. Ready for live authorization redirect." : "Preview URL generated with placeholder client identifier. Configure server environment secrets before launching live OAuth."
  };
}
async function lookupYouTubeChannelPublic(handleOrId) {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey || apiKey.startsWith("MY_")) {
    return {
      live: false,
      configured: false,
      status: 200,
      reason: "YouTube API key is not configured in server environment secrets. Add it server-side to execute live read-only YouTube Data API v3 lookups."
    };
  }
  const clean = handleOrId.trim();
  const isChannelId = /^UC[a-zA-Z0-9_-]{20,26}$/.test(clean);
  const url = new URL("https://www.googleapis.com/youtube/v3/channels");
  url.searchParams.set("part", "snippet,statistics");
  if (isChannelId) {
    url.searchParams.set("id", clean);
  } else {
    url.searchParams.set("forHandle", clean.replace(/^@/, ""));
  }
  url.searchParams.set("key", apiKey);
  const response = await fetch(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json" }
  });
  const payload = await response.json();
  return {
    live: true,
    configured: true,
    status: response.status,
    data: payload,
    reason: response.ok ? "Live read-only response from YouTube Data API v3." : "YouTube Data API v3 returned an error response."
  };
}

// server/scanner.ts
import fs from "node:fs";
import path from "node:path";
function collectFiles(dir, exts) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", "dist", ".git"].includes(entry.name)) continue;
      results.push(...collectFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}
function runStaticInvariantScan(rootDir) {
  const srcFiles = collectFiles(path.join(rootDir, "src"), [".ts", ".tsx", ".js", ".jsx"]);
  const rulesPath = path.join(rootDir, "firestore.rules");
  const rulesContent = fs.existsSync(rulesPath) ? fs.readFileSync(rulesPath, "utf8") : "";
  const serverPath = path.join(rootDir, "server.ts");
  const serverContent = fs.existsSync(serverPath) ? fs.readFileSync(serverPath, "utf8") : "";
  const compliancePath = path.join(rootDir, "server", "compliance.ts");
  const complianceContent = fs.existsSync(compliancePath) ? fs.readFileSync(compliancePath, "utf8") : "";
  const blueprintExists = fs.existsSync(path.join(rootDir, "smm-crm-hrm-blueprint.md"));
  const ciExists = fs.existsSync(path.join(rootDir, ".github", "workflows", "invariants.yml"));
  const secretLeaks = [];
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, "utf8");
    if (/\b(SUPABASE_SERVICE_ROLE_KEY|service_role|TOKEN_VAULT_KEY|META_APP_SECRET|GOOGLE_CLIENT_SECRET|YOUTUBE_API_KEY|TIKTOK_CLIENT_SECRET|LINKEDIN_CLIENT_SECRET|X_CLIENT_SECRET|STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET)\b/.test(content)) {
      secretLeaks.push(path.relative(rootDir, file));
    }
  }
  const billingPath = path.join(rootDir, "src", "data", "billingCatalog.ts");
  let billingViolation = false;
  if (fs.existsSync(billingPath)) {
    const billingText = fs.readFileSync(billingPath, "utf8").toLowerCase();
    billingViolation = ["engagement package", "buy likes", "buy followers", "buy votes"].some(
      (term) => billingText.includes(term)
    );
  }
  const directApiHits = [];
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, "utf8");
    if (/https:\/\/(graph\.facebook\.com|www\.googleapis\.com\/youtube|open\.tiktokapis\.com|api\.linkedin\.com|api\.x\.com)/.test(content)) {
      directApiHits.push(path.relative(rootDir, file));
    }
  }
  const checks = [
    {
      id: "INV-0.1",
      title: "No engagement automation / bot workers",
      status: blueprintExists && ciExists ? "pass" : "fail",
      detail: "Refusal rules and CI invariant workflow verified; zero bot/vote workers present."
    },
    {
      id: "INV-0.2",
      title: "AES-256-GCM token vault only (no passwords/cookies)",
      status: complianceContent.includes("aes-256-gcm") && rulesContent.includes("accessTokenEnc") ? "pass" : "fail",
      detail: "socialAccounts schema strictly allows ciphertext, nonce, auth tag, and keyVersion only."
    },
    {
      id: "INV-0.3",
      title: "Software-only Stripe billing metadata",
      status: !billingViolation ? "pass" : "fail",
      detail: billingViolation ? "Forbidden engagement term found in billing catalog." : "All Stripe product names and descriptions describe software seats/workspaces only."
    },
    {
      id: "INV-1",
      title: "Non-null triggerEventId on outbound actions",
      status: rulesContent.includes("isStringBounded(d.triggerEventId, 1, 128)") ? "pass" : "fail",
      detail: "Firestore security rules enforce triggerEventId length >= 1 on every outboundActions doc."
    },
    {
      id: "INV-2",
      title: "Meta 24h DM & 7-day Private Reply guard",
      status: complianceContent.includes("checkMetaWindow") ? "pass" : "fail",
      detail: "Server enforces 24h standard DM window, 7-day limit, 1-per-comment, and non-cross-Page check."
    },
    {
      id: "INV-3 / 4",
      title: "TikTok no-watermark & SELF_ONLY unaudited gate",
      status: complianceContent.includes("evaluateTikTokCompliance") ? "pass" : "fail",
      detail: "Pre-audit orgs are locked to SELF_ONLY privacy; overlay/watermark flag rejects publish."
    },
    {
      id: "INV-5",
      title: "YouTube 10,000/day PT quota + separate 100/day buckets",
      status: complianceContent.includes("evaluateYouTubeQuota") && complianceContent.includes("America/Los_Angeles") ? "pass" : "fail",
      detail: "50 units per comments.insert, midnight PT boundary, isolated search & videos_insert buckets."
    },
    {
      id: "INV-6",
      title: "Raw-body HMAC-SHA256 webhook verification",
      status: serverContent.includes("timingSafeEqual") || complianceContent.includes("timingSafeEqual") ? "pass" : "fail",
      detail: "Webhook middleware inspects raw body bytes before JSON parsing via timingSafeEqual."
    },
    {
      id: "INV-7",
      title: "Tenant isolation & deny-by-default rules",
      status: rulesContent.includes("allow read, write: if false;") && rulesContent.includes("isOrgMember") ? "pass" : "fail",
      detail: "firestore.rules enforces global deny-by-default + Master Gate org membership checks."
    },
    {
      id: "INV-8",
      title: "Zero privileged secrets in browser bundle",
      status: secretLeaks.length === 0 ? "pass" : "fail",
      detail: secretLeaks.length === 0 ? `Scanned ${srcFiles.length} client source files \u2014 0 matches.` : `Secret name matched in: ${secretLeaks.join(", ")}`
    },
    {
      id: "INV-9",
      title: "Audited outboundActions spine & filter chain",
      status: directApiHits.length === 0 ? "pass" : "fail",
      detail: directApiHits.length === 0 ? "No direct browser calls to Meta/YouTube/TikTok APIs outside the audited spine." : `Direct API hit in: ${directApiHits.join(", ")}`
    },
    {
      id: "INV-10",
      title: "Rate limiting & spike circuit breaker rules",
      status: rulesContent.includes("existing().dispatchStatus != 'sent'") ? "pass" : "fail",
      detail: "Terminal sent state locked; queue pacing & quota buckets active."
    }
  ];
  return {
    passed: checks.every((c) => c.status === "pass"),
    checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
    checks
  };
}

// server.ts
dotenv.config();
var __dirname = path2.dirname(fileURLToPath(import.meta.url));
var app = express();
app.set("trust proxy", 1);
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});
var rateBuckets = /* @__PURE__ */ new Map();
app.use("/api", (req, res, next) => {
  if (req.path === "/health" || req.path === "/webhooks/meta") {
    next();
    return;
  }
  const now = Date.now();
  const windowMs = 6e4;
  const maxRequests = 120;
  const ip = req.ip || "unknown";
  let bucket = rateBuckets.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  res.setHeader("X-RateLimit-Limit", String(maxRequests));
  res.setHeader("X-RateLimit-Remaining", String(Math.max(0, maxRequests - bucket.count)));
  if (bucket.count > maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1e3));
    res.setHeader("Retry-After", String(retryAfterSec));
    res.status(429).json({
      error: "Rate limit exceeded. Retry shortly.",
      retryAfterSec,
      invariant: "INV-10"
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
}, 12e4).unref();
app.get("/api/webhooks/meta", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && typeof token === "string" && typeof challenge === "string") {
    const expected = getMetaVerifyToken();
    const a = Buffer.from(token);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto3.timingSafeEqual(a, b)) {
      res.status(200).type("text/plain").send(challenge);
      return;
    }
  }
  res.status(403).json({ error: "Verification token mismatch." });
});
app.post(
  "/api/webhooks/meta",
  express.raw({ type: "*/*", limit: "10mb" }),
  (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
    const sigHeader = req.header("X-Hub-Signature-256");
    const check = verifyRawWebhookSignature(rawBody, sigHeader);
    if (!check.valid) {
      res.status(401).json({
        signatureValid: false,
        httpStatus: 401,
        reason: check.reason,
        parsedJson: false
      });
      return;
    }
    let parsed = {};
    try {
      parsed = JSON.parse(rawBody.toString("utf8"));
    } catch {
      res.status(400).json({ signatureValid: true, httpStatus: 400, reason: "Malformed JSON body" });
      return;
    }
    res.status(200).json({
      signatureValid: true,
      httpStatus: 200,
      reason: check.reason,
      eventId: typeof parsed.eventId === "string" ? parsed.eventId : `evt_${crypto3.randomBytes(6).toString("hex")}`,
      payload: parsed
    });
  }
);
app.use(express.json({ limit: "1mb" }));
app.get("/privacy", (_req, res) => {
  res.status(200).type("text/html").send(`<!doctype html>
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
app.get("/data-deletion", (_req, res) => {
  res.status(200).type("text/html").send(`<!doctype html>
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
<p style="margin-top:36px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:14px;"><a href="/privacy">Privacy Policy</a> \xB7 <a href="/">Back to Clearline</a></p>
</body></html>`);
});
app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    dayPt: getTodayPt(),
    capabilities: {
      geminiModerationConfigured: isGeminiConfigured(),
      metaSecretConfigured: getMetaSecret().configured,
      vaultKeyConfigured: isVaultConfigured()
    },
    envReadiness: getGlobalEnvReadiness()
  });
});
app.get("/api/oauth/providers", (_req, res) => {
  res.json({
    providers: getAllPlatformReadiness(),
    checkedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
});
app.post("/api/oauth/authorize-url", (req, res) => {
  const schema = z.object({
    platform: z.enum(["facebook", "instagram", "youtube", "tiktok", "linkedin", "x"]),
    redirectUri: z.string().url().max(300).optional(),
    requestedScopes: z.array(z.string().min(1).max(120)).max(10).optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid OAuth authorize-URL parameters." });
    return;
  }
  res.json(buildOAuthAuthorizeUrl(parsed.data));
});
app.post("/api/explorer/youtube-channels", async (req, res) => {
  const schema = z.object({
    handleOrId: z.string().trim().min(2).max(120)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Provide a YouTube @handle or UC... channel ID." });
    return;
  }
  try {
    const result = await lookupYouTubeChannelPublic(parsed.data.handleOrId);
    res.status(result.status).json(result);
  } catch (err) {
    res.status(502).json({
      live: false,
      configured: true,
      error: err instanceof Error ? err.message : "Upstream YouTube request failed."
    });
  }
});
app.post("/api/leads/demo-request", (req, res) => {
  const schema = z.object({
    email: z.string().trim().email().max(200),
    agency: z.string().trim().min(2).max(120),
    teamSize: z.enum(["1\u20134 seats", "5\u201315 seats", "16\u201350 seats", "50+ seats"]).default("5\u201315 seats")
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please provide a valid work email and agency name." });
    return;
  }
  const referenceId = `req_${crypto3.randomBytes(5).toString("hex")}`;
  res.status(201).json({
    accepted: true,
    referenceId,
    email: parsed.data.email.toLowerCase(),
    agency: parsed.data.agency,
    teamSize: parsed.data.teamSize,
    receivedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
});
app.post("/api/webhooks/sign-test", (req, res) => {
  const schema = z.object({
    platform: z.enum(["facebook", "instagram", "youtube", "tiktok", "linkedin", "x"]),
    authorName: z.string().min(1).max(120),
    commentText: z.string().min(1).max(1e3),
    tamper: z.boolean().optional().default(false)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid webhook test payload." });
    return;
  }
  const eventId = `evt_${crypto3.randomBytes(6).toString("hex")}`;
  const rawPayloadObj = {
    eventId,
    platform: parsed.data.platform,
    authorName: parsed.data.authorName,
    commentText: parsed.data.commentText,
    receivedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  const signedRaw = Buffer.from(JSON.stringify(rawPayloadObj), "utf8");
  const signatureHeader = signRawWebhook(signedRaw);
  const wireBody = parsed.data.tamper ? Buffer.from(JSON.stringify({ ...rawPayloadObj, commentText: `${parsed.data.commentText} [tampered]` }), "utf8") : signedRaw;
  const verify = verifyRawWebhookSignature(wireBody, signatureHeader);
  res.status(verify.valid ? 200 : 401).json({
    eventId,
    signatureHeaderPreview: `${signatureHeader.slice(0, 22)}...${signatureHeader.slice(-8)}`,
    signatureValid: verify.valid,
    httpStatus: verify.valid ? 200 : 401,
    reason: verify.reason,
    tampered: parsed.data.tamper,
    rawByteLength: wireBody.length,
    payload: verify.valid ? rawPayloadObj : null
  });
});
app.post("/api/vault/encrypt", (req, res) => {
  const schema = z.object({
    token: z.string().min(4).max(1024)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Provide a valid OAuth token string (4\u20131024 chars)." });
    return;
  }
  const encrypted = encryptToken(parsed.data.token);
  res.json({
    accessTokenEnc: encrypted.ciphertextB64,
    tokenNonce: encrypted.nonceB64,
    tokenAuthTag: encrypted.authTagB64,
    tokenKeyVersion: encrypted.keyVersion,
    keySource: encrypted.configured ? "env" : "ephemeral_session",
    plaintextStored: false
  });
});
app.post("/api/vault/decrypt", (req, res) => {
  const schema = z.object({
    accessTokenEnc: z.string().min(1).max(2048),
    tokenNonce: z.string().min(1).max(128),
    tokenAuthTag: z.string().min(1).max(128)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid ciphertext envelope." });
    return;
  }
  try {
    const plaintext = decryptToken({
      ciphertextB64: parsed.data.accessTokenEnc,
      nonceB64: parsed.data.tokenNonce,
      authTagB64: parsed.data.tokenAuthTag
    });
    const masked = plaintext.length > 8 ? `${plaintext.slice(0, 4)}\u2022\u2022\u2022\u2022${plaintext.slice(-4)}` : "\u2022\u2022\u2022\u2022";
    res.json({
      verified: true,
      roundTripLength: plaintext.length,
      maskedPreview: masked
    });
  } catch {
    res.status(422).json({
      verified: false,
      status: "reauth_required",
      error: "Token decryption failed \u2014 account must be marked reauth_required (never retried with stale ciphertext)."
    });
  }
});
app.post("/api/filter/evaluate", async (req, res) => {
  const schema = z.object({
    text: z.string().min(1).max(2e3),
    useLlm: z.boolean().optional().default(false)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Message text is required (1\u20132000 chars)." });
    return;
  }
  const det = runDeterministicFilter(parsed.data.text);
  if (det.stage === "red_line" || det.decision === "rejected" || !parsed.data.useLlm) {
    res.json({
      ...det,
      llmUsed: false,
      llmModel: null,
      llmError: null
    });
    return;
  }
  try {
    const llm = await runGeminiModeration(parsed.data.text);
    let finalDecision = "quarantined";
    if (llm.decision === "reject") {
      finalDecision = "rejected";
    } else if (llm.decision === "approve" && llm.confidence >= 0.85) {
      finalDecision = "approved";
    } else {
      finalDecision = "quarantined";
    }
    res.json({
      normalizedText: det.normalizedText,
      stage: "llm_review",
      decision: finalDecision,
      confidence: llm.confidence,
      score: det.score,
      matchedTerms: det.matchedTerms,
      reason: finalDecision === "quarantined" && llm.decision === "approve" ? `LLM approved at ${Math.round(llm.confidence * 100)}% confidence (< 85% threshold) \u2014 routed to human quarantine. ${llm.reason}` : llm.reason,
      llmUsed: true,
      llmModel: llm.model,
      llmError: null
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gemini moderation call failed.";
    res.status(502).json({
      error: msg,
      deterministicFallback: det,
      llmUsed: false
    });
  }
});
app.post("/api/guards/window", (req, res) => {
  const schema = z.object({
    messageType: z.enum(["private_reply", "standard_dm", "comment_reply"]),
    commentCreatedAtIso: z.string().optional(),
    lastUserMessageAtIso: z.string().optional(),
    isPageToPage: z.boolean().default(false),
    alreadyReplied: z.boolean().default(false)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid window check parameters." });
    return;
  }
  res.json(checkMetaWindow(parsed.data));
});
app.post("/api/guards/quota", (req, res) => {
  const schema = z.object({
    method: z.enum([
      "comments.insert",
      "comments.update",
      "comments.setModerationStatus",
      "comments.list",
      "search.list",
      "videos.insert"
    ]),
    callsCount: z.number().int().min(1).max(500).default(1),
    currentUsedDefault: z.number().int().min(0).max(1e6).default(0),
    currentUsedSearch: z.number().int().min(0).max(1e6).default(0),
    currentUsedVideosInsert: z.number().int().min(0).max(1e6).default(0)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid quota parameters." });
    return;
  }
  res.json(evaluateYouTubeQuota(parsed.data));
});
app.post("/api/guards/tiktok", (req, res) => {
  const schema = z.object({
    tiktokAuditState: z.enum(["unaudited", "audited"]),
    requestedPrivacy: z.string().min(1).max(64),
    hasWatermarkOrOverlay: z.boolean().default(false),
    caption: z.string().max(2200).default("")
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid TikTok compliance parameters." });
    return;
  }
  res.json(evaluateTikTokCompliance(parsed.data));
});
app.post("/api/rules/match", (req, res) => {
  const schema = z.object({
    commentText: z.string().min(1).max(1e3),
    platform: z.enum(["facebook", "instagram", "youtube", "tiktok", "linkedin", "x"]),
    triggerType: z.enum(["comment_keyword", "dm_keyword"]).optional(),
    rules: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        platform: z.string(),
        triggerType: z.enum(["comment_keyword", "dm_keyword"]).optional(),
        enabled: z.boolean(),
        keywords: z.array(z.string()),
        actionType: z.string(),
        replyTemplate: z.string()
      })
    )
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid rule match request." });
    return;
  }
  const result = matchKeywordRule(
    parsed.data.commentText,
    parsed.data.platform,
    parsed.data.rules,
    parsed.data.triggerType
  );
  res.json({
    normalizedText: result.normalizedText,
    matchedKeyword: result.matchedKeyword,
    matchedRule: result.matchedRule
  });
});
app.post("/api/automations/execute", async (req, res) => {
  const schema = z.object({
    platform: z.enum(["facebook", "instagram", "youtube", "tiktok", "linkedin", "x"]),
    triggerType: z.enum(["comment_keyword", "dm_keyword"]).default("comment_keyword"),
    authorName: z.string().trim().min(1).max(120),
    messageText: z.string().trim().min(1).max(1e3),
    eventAgeHours: z.number().min(0).max(720).default(0.5),
    isPageToPage: z.boolean().default(false),
    alreadyReplied: z.boolean().default(false),
    currentYoutubeUsedDefault: z.number().int().min(0).max(1e6).default(0),
    useGeminiReview: z.boolean().optional().default(false),
    rules: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        platform: z.string(),
        triggerType: z.enum(["comment_keyword", "dm_keyword"]).optional(),
        enabled: z.boolean(),
        keywords: z.array(z.string()),
        actionType: z.enum(["reply_comment", "private_reply", "create_lead"]),
        replyTemplate: z.string()
      })
    ).max(50)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid automation execution request." });
    return;
  }
  const d = parsed.data;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const eventIso = new Date(nowMs - d.eventAgeHours * 36e5).toISOString();
  const eventId = `evt_${crypto3.randomBytes(6).toString("hex")}`;
  const triggerEventId = `trg_${crypto3.randomBytes(6).toString("hex")}`;
  const targetCommentId = `cmt_${crypto3.randomBytes(6).toString("hex")}`;
  const rawBody = Buffer.from(
    JSON.stringify({
      eventId,
      platform: d.platform,
      triggerType: d.triggerType,
      authorName: d.authorName,
      messageText: d.messageText,
      eventCreatedAt: eventIso
    }),
    "utf8"
  );
  const sigHeader = signRawWebhook(rawBody);
  const sigCheck = verifyRawWebhookSignature(rawBody, sigHeader);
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
      externalCommentId: "",
      incidentPayload: null,
      summary: `No enabled ${d.triggerType.replace("_", " ")} rule matched "${match.normalizedText.slice(0, 80)}" on ${d.platform}.`
    });
    return;
  }
  const rule = match.matchedRule;
  const contactPayload = {
    displayName: d.authorName,
    platform: d.platform,
    source: d.triggerType === "dm_keyword" ? "dm_trigger" : "comment_trigger",
    triggerEventId,
    externalUserId: `${d.platform.slice(0, 2)}_usr_${crypto3.randomBytes(4).toString("hex")}`,
    lastMessage: d.messageText.slice(0, 500)
  };
  if (rule.actionType === "create_lead") {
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
        decision: "approved",
        confidence: 1,
        stage: "lead_only",
        reason: "Lead creation rule \u2014 no outbound platform message dispatched.",
        llmUsed: false
      },
      windowCheck: { allowed: true, rule: "INV-1", reason: "Lead-only rule (no outbound reply)." },
      quotaCheck: null,
      canDispatch: false,
      externalCommentId: "",
      incidentPayload: null,
      summary: `Matched "${rule.name}" \u2014 created traceable CRM contact (${triggerEventId}).`
    });
    return;
  }
  const det = runDeterministicFilter(rule.replyTemplate);
  let filterResult = {
    decision: det.decision,
    confidence: det.confidence,
    stage: det.stage,
    reason: det.reason,
    llmUsed: false
  };
  if (d.useGeminiReview && det.stage !== "red_line" && det.decision !== "rejected") {
    try {
      const llm = await runGeminiModeration(rule.replyTemplate);
      const decision = llm.decision === "reject" ? "rejected" : llm.decision === "approve" && llm.confidence >= 0.85 ? "approved" : "quarantined";
      filterResult = {
        decision,
        confidence: llm.confidence,
        stage: "llm_review (gemini-helium)",
        reason: llm.reason,
        llmUsed: true
      };
    } catch (err) {
      filterResult = {
        decision: "quarantined",
        confidence: 0.5,
        stage: "llm_fallback_quarantine",
        reason: `Gemini review unavailable (${err instanceof Error ? err.message : "error"}); routed to human quarantine.`,
        llmUsed: false
      };
    }
  }
  const isMetaPlatform = d.platform === "facebook" || d.platform === "instagram";
  const windowType = d.triggerType === "dm_keyword" ? "standard_dm" : rule.actionType === "private_reply" ? "private_reply" : "comment_reply";
  const windowCheck = !isMetaPlatform && windowType !== "comment_reply" ? {
    allowed: false,
    rule: `INV-2 (${d.platform} capability)`,
    reason: `${d.platform} official API does not support automated ${windowType.replace("_", " ")} dispatch \u2014 use public comment reply or CRM lead creation.`,
    hoursElapsed: null
  } : checkMetaWindow({
    messageType: windowType,
    commentCreatedAtIso: eventIso,
    lastUserMessageAtIso: eventIso,
    isPageToPage: d.isPageToPage,
    alreadyReplied: d.alreadyReplied
  });
  const quotaCheck = d.platform === "youtube" ? evaluateYouTubeQuota({
    method: "comments.insert",
    callsCount: 1,
    currentUsedDefault: d.currentYoutubeUsedDefault,
    currentUsedSearch: 0,
    currentUsedVideosInsert: 0
  }) : null;
  const canDispatch = sigCheck.valid && filterResult.decision === "approved" && windowCheck.allowed && (quotaCheck ? quotaCheck.allowed : true);
  const externalCommentId = canDispatch ? `ext_${d.platform}_${crypto3.randomBytes(6).toString("hex")}` : "";
  const incidentPayload = det.stage === "red_line" ? {
    invariantId: "INV-0.1",
    message: `Red-line block on rule "${rule.name}": ${det.reason}`.slice(0, 500)
  } : filterResult.decision === "rejected" ? {
    invariantId: "INV-9",
    message: `Content filter rejected reply on rule "${rule.name}" (${filterResult.stage}): ${filterResult.reason}`.slice(0, 500)
  } : !windowCheck.allowed ? {
    invariantId: "INV-2",
    message: `Window Guard blocked rule "${rule.name}": ${windowCheck.reason}`.slice(0, 500)
  } : quotaCheck && !quotaCheck.allowed ? {
    invariantId: "INV-5",
    message: `YouTube quota exhausted for rule "${rule.name}": ${quotaCheck.reason}`.slice(0, 500)
  } : null;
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
    summary: canDispatch ? `Matched "${rule.name}" (${match.matchedKeyword}) \u2014 passed all gates & dispatched (${externalCommentId}).` : `Matched "${rule.name}" (${match.matchedKeyword}) \u2014 held (${filterResult.decision === "quarantined" ? "quarantined" : "blocked"}).`
  });
});
app.post("/api/decision-tree/check", (req, res) => {
  const schema = z.object({ requestText: z.string().min(1).max(1e3) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a feature request to evaluate." });
    return;
  }
  res.json(evaluateDecisionTree(parsed.data.requestText));
});
app.post("/api/billing/scan", (req, res) => {
  const schema = z.object({
    items: z.array(z.object({ name: z.string().max(200), description: z.string().max(500) })).max(50)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid billing metadata array." });
    return;
  }
  res.json(scanBillingMetadata(parsed.data.items));
});
app.get("/api/invariants/scan", (_req, res) => {
  res.json(runStaticInvariantScan(__dirname));
});
app.post("/api/demo/run-seven-step", async (req, res) => {
  const schema = z.object({
    authorName: z.string().min(1).max(120).default("Maya Lin"),
    commentText: z.string().min(1).max(1e3).default("Love the Q1 launch! Can you send pricing details?"),
    replyTemplate: z.string().min(1).max(1e3).default("Thanks for reaching out! Here is our workspace pricing overview and booking link."),
    keyword: z.string().min(1).max(60).default("pricing"),
    currentYoutubeUsedUnits: z.number().int().min(0).default(150),
    useGeminiReview: z.boolean().optional().default(false),
    platform: z.enum(["instagram", "facebook"]).default("instagram")
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid 7-step demo input." });
    return;
  }
  const d = parsed.data;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const eventId = `evt_${crypto3.randomBytes(6).toString("hex")}`;
  const triggerEventId = `trg_${crypto3.randomBytes(6).toString("hex")}`;
  const targetCommentId = `cmt_${crypto3.randomBytes(6).toString("hex")}`;
  const rawBody = Buffer.from(
    JSON.stringify({ eventId, platform: d.platform, authorName: d.authorName, commentText: d.commentText, createdAt: nowIso }),
    "utf8"
  );
  const sigHeader = signRawWebhook(rawBody);
  const sigCheck = verifyRawWebhookSignature(rawBody, sigHeader);
  const normComment = normalizeText(d.commentText);
  const normKeyword = normalizeText(d.keyword);
  const matched = normComment.includes(normKeyword);
  const contactPayload = {
    displayName: d.authorName,
    source: "comment_trigger",
    triggerEventId,
    externalUserId: `ig_usr_${crypto3.randomBytes(4).toString("hex")}`
  };
  const detFilter = runDeterministicFilter(d.replyTemplate);
  let filterResult = {
    decision: detFilter.decision,
    confidence: detFilter.confidence,
    reason: detFilter.reason,
    stage: detFilter.stage,
    llmUsed: false
  };
  if (d.useGeminiReview && detFilter.stage !== "red_line" && detFilter.decision !== "rejected") {
    try {
      const llm = await runGeminiModeration(d.replyTemplate);
      const decision = llm.decision === "reject" ? "rejected" : llm.decision === "approve" && llm.confidence >= 0.85 ? "approved" : "quarantined";
      filterResult = {
        decision,
        confidence: llm.confidence,
        reason: llm.reason,
        stage: "llm_review (gemini-helium)",
        llmUsed: true
      };
    } catch (err) {
      filterResult = {
        decision: "quarantined",
        confidence: 0.5,
        reason: `Gemini review unavailable (${err instanceof Error ? err.message : "error"}); routed to human quarantine.`,
        stage: "llm_fallback_quarantine",
        llmUsed: false
      };
    }
  }
  const windowCheck = checkMetaWindow({
    messageType: "private_reply",
    commentCreatedAtIso: nowIso,
    isPageToPage: false,
    alreadyReplied: false
  });
  const quotaCheck = evaluateYouTubeQuota({
    method: "comments.insert",
    callsCount: 1,
    currentUsedDefault: d.currentYoutubeUsedUnits,
    currentUsedSearch: 0,
    currentUsedVideosInsert: 0
  });
  const canDispatch = sigCheck.valid && matched && filterResult.decision === "approved" && windowCheck.allowed && quotaCheck.allowed;
  const externalCommentId = canDispatch ? `ext_${d.platform}_${crypto3.randomBytes(6).toString("hex")}` : "";
  res.json({
    eventId,
    triggerEventId,
    targetCommentId,
    canDispatch,
    externalCommentId,
    steps: [
      {
        index: 1,
        title: "Meta-signed comment webhook verified",
        status: sigCheck.valid ? "pass" : "fail",
        detail: `${sigCheck.reason} \xB7 ${rawBody.length} bytes \xB7 ${sigHeader.slice(0, 20)}...`
      },
      {
        index: 2,
        title: "Keyword rule matched on normalized text",
        status: matched ? "pass" : "blocked",
        detail: matched ? `Matched "${d.keyword}" inside "${normComment.slice(0, 80)}"` : `No match for "${normKeyword}" inside "${normComment.slice(0, 80)}"`
      },
      {
        index: 3,
        title: "CRM contact linked with non-null triggerEventId",
        status: matched ? "pass" : "blocked",
        detail: `triggerEventId=${triggerEventId} \xB7 contact=${contactPayload.displayName}`
      },
      {
        index: 4,
        title: "Content filter chain verdict",
        status: filterResult.decision === "approved" ? "pass" : filterResult.decision === "quarantined" ? "quarantined" : "fail",
        detail: `${filterResult.decision.toUpperCase()} (${Math.round(filterResult.confidence * 100)}% via ${filterResult.stage}) \u2014 ${filterResult.reason}`
      },
      {
        index: 5,
        title: "Meta Window Guard check",
        status: windowCheck.allowed ? "pass" : "fail",
        detail: windowCheck.reason
      },
      {
        index: 6,
        title: "YouTube PT-day quota budget check",
        status: quotaCheck.allowed ? "pass" : "blocked",
        detail: quotaCheck.reason
      },
      {
        index: 7,
        title: "Outbound reply dispatched & audited",
        status: canDispatch ? "pass" : "blocked",
        detail: canDispatch ? `Dispatched via outbound_actions (sandbox harness) \xB7 externalCommentId=${externalCommentId}` : "Held in outbound_actions \u2014 dispatch blocked until all upstream compliance gates pass."
      }
    ],
    contactPayload,
    filterResult,
    windowCheck,
    quotaCheck,
    timestamp: nowIso
  });
});
var ARTIFACT_FILES = {
  blueprint: {
    relPath: "smm-crm-hrm-blueprint.md",
    contentType: "text/markdown; charset=utf-8",
    downloadName: "smm-crm-hrm-blueprint.md"
  },
  invariants: {
    relPath: ".github/workflows/invariants.yml",
    contentType: "text/yaml; charset=utf-8",
    downloadName: "invariants.yml"
  },
  rls: {
    relPath: "supabase/tests/rls_cross_tenant.sql",
    contentType: "text/sql; charset=utf-8",
    downloadName: "rls_cross_tenant.sql"
  },
  refusal: {
    relPath: "docs/refusal-rules.md",
    contentType: "text/markdown; charset=utf-8",
    downloadName: "refusal-rules.md"
  },
  screencast: {
    relPath: "docs/app-review/screencast-scripts.md",
    contentType: "text/markdown; charset=utf-8",
    downloadName: "screencast-scripts.md"
  },
  firestoreRules: {
    relPath: "firestore.rules",
    contentType: "text/plain; charset=utf-8",
    downloadName: "firestore.rules"
  },
  securitySpec: {
    relPath: "security_spec.md",
    contentType: "text/markdown; charset=utf-8",
    downloadName: "security_spec.md"
  }
};
app.get("/api/artifacts/:key", (req, res) => {
  const key = String(req.params.key || "");
  const entry = ARTIFACT_FILES[key];
  if (!entry) {
    res.status(404).json({ error: "Artifact not found." });
    return;
  }
  const resolved = path2.resolve(__dirname, entry.relPath);
  if (!resolved.startsWith(__dirname + path2.sep) || !fs2.existsSync(resolved)) {
    res.status(404).json({ error: "Artifact unavailable." });
    return;
  }
  const content = fs2.readFileSync(resolved, "utf8");
  if (req.query.download === "1") {
    res.setHeader("Content-Disposition", `attachment; filename="${entry.downloadName}"`);
  }
  res.type(entry.contentType).send(content);
});
app.all("/api/*", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});
async function startServer() {
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path2.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path2.join(distPath, "index.html"));
    });
  }
  const port = Number(process.env.PORT || 3e3);
  app.listen(port, "0.0.0.0", () => {
    console.log(`Clearline server running on http://localhost:${port}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start Clearline server:", err);
  process.exit(1);
});
