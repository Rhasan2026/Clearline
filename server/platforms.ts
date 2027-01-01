import crypto from 'node:crypto';
import type { Platform } from './compliance.ts';

export interface PlatformProviderSpec {
  id: Platform;
  label: string;
  vendor: string;
  apiBase: string;
  authEndpoint: string;
  docsUrl: string;
  minimalScopes: string[];
  pkceRecommended: boolean;
  webhookSupported: boolean;
  complianceNote: string;
  envGroups: {
    clientIdVar: string;
    clientSecretVar: string;
    redirectUriVar: string;
    extraVar?: string;
  };
  sampleMethods: Array<{
    method: 'GET' | 'POST';
    path: string;
    summary: string;
    scope: string;
  }>;
}

export const PLATFORM_PROVIDERS: Record<Platform, PlatformProviderSpec> = {
  instagram: {
    id: 'instagram',
    label: 'Instagram Business',
    vendor: 'Meta Graph API',
    apiBase: 'https://graph.facebook.com/v21.0',
    authEndpoint: 'https://www.facebook.com/v21.0/dialog/oauth',
    docsUrl: 'https://developers.facebook.com/docs/instagram-platform',
    minimalScopes: [
      'instagram_basic',
      'instagram_content_publish',
      'instagram_manage_comments',
      'instagram_manage_messages',
    ],
    pkceRecommended: false,
    webhookSupported: true,
    complianceNote: 'INV-2: 24h DM window & single 7-day non-cross-Page Private Reply enforced.',
    envGroups: {
      clientIdVar: 'META_APP_ID',
      clientSecretVar: 'META_APP_SECRET',
      redirectUriVar: 'META_REDIRECT_URI',
      extraVar: 'META_VERIFY_TOKEN',
    },
    sampleMethods: [
      { method: 'POST', path: '/{ig-user-id}/media', summary: 'Create media container for user-approved post', scope: 'instagram_content_publish' },
      { method: 'POST', path: '/{ig-user-id}/media_publish', summary: 'Publish container after Client Portal sign-off', scope: 'instagram_content_publish' },
      { method: 'POST', path: '/{comment-id}/replies', summary: 'Post keyword-triggered public comment reply', scope: 'instagram_manage_comments' },
      { method: 'POST', path: '/{page-id}/messages', summary: 'Send single Private Reply inside 7-day limit', scope: 'instagram_manage_messages' },
    ],
  },
  facebook: {
    id: 'facebook',
    label: 'Facebook Page',
    vendor: 'Meta Graph API',
    apiBase: 'https://graph.facebook.com/v21.0',
    authEndpoint: 'https://www.facebook.com/v21.0/dialog/oauth',
    docsUrl: 'https://developers.facebook.com/docs/pages-api',
    minimalScopes: ['pages_manage_posts', 'pages_read_engagement', 'pages_manage_metadata'],
    pkceRecommended: false,
    webhookSupported: true,
    complianceNote: 'INV-6: Raw-body HMAC-SHA256 webhook verification runs before JSON parsing.',
    envGroups: {
      clientIdVar: 'META_APP_ID',
      clientSecretVar: 'META_APP_SECRET',
      redirectUriVar: 'META_REDIRECT_URI',
      extraVar: 'META_VERIFY_TOKEN',
    },
    sampleMethods: [
      { method: 'POST', path: '/{page-id}/feed', summary: 'Publish scheduled Page post after approval', scope: 'pages_manage_posts' },
      { method: 'GET', path: '/{page-id}/feed', summary: 'Fetch published Page posts for audit history', scope: 'pages_read_engagement' },
      { method: 'POST', path: '/{comment-id}/comments', summary: 'Reply publicly to user-initiated comment', scope: 'pages_manage_posts' },
    ],
  },
  youtube: {
    id: 'youtube',
    label: 'YouTube Data API v3',
    vendor: 'Google APIs',
    apiBase: 'https://www.googleapis.com/youtube/v3',
    authEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    docsUrl: 'https://developers.google.com/youtube/v3/docs',
    minimalScopes: [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube.force-ssl',
      'https://www.googleapis.com/auth/yt-analytics.readonly',
    ],
    pkceRecommended: true,
    webhookSupported: false,
    complianceNote: 'INV-5: 10,000/day PT pool, 50u comments.insert, isolated 100/day search & videos buckets.',
    envGroups: {
      clientIdVar: 'GOOGLE_CLIENT_ID',
      clientSecretVar: 'GOOGLE_CLIENT_SECRET',
      redirectUriVar: 'GOOGLE_REDIRECT_URI',
      extraVar: 'YOUTUBE_API_KEY',
    },
    sampleMethods: [
      { method: 'GET', path: '/channels?part=snippet,statistics&mine=true', summary: 'List authorized channel metadata', scope: 'yt-analytics.readonly' },
      { method: 'GET', path: '/commentThreads?part=snippet&allThreadsRelatedToChannelId=...', summary: 'Fetch incoming video comments (1 unit)', scope: 'youtube.force-ssl' },
      { method: 'POST', path: '/comments?part=snippet', summary: 'Insert compliant comment reply (50 units)', scope: 'youtube.force-ssl' },
      { method: 'POST', path: '/videos?part=snippet,status', summary: 'Upload approved video (separate 100/day bucket)', scope: 'youtube.upload' },
    ],
  },
  tiktok: {
    id: 'tiktok',
    label: 'TikTok Direct Post',
    vendor: 'TikTok for Developers',
    apiBase: 'https://open.tiktokapis.com/v2',
    authEndpoint: 'https://www.tiktok.com/v2/auth/authorize/',
    docsUrl: 'https://developers.tiktok.com/doc/content-posting-api-get-started',
    minimalScopes: ['user.info.basic', 'video.upload', 'video.publish'],
    pkceRecommended: true,
    webhookSupported: true,
    complianceNote: 'INV-3 / INV-4: Watermark-free enforcement & SELF_ONLY lock prior to platform audit.',
    envGroups: {
      clientIdVar: 'TIKTOK_CLIENT_KEY',
      clientSecretVar: 'TIKTOK_CLIENT_SECRET',
      redirectUriVar: 'TIKTOK_REDIRECT_URI',
    },
    sampleMethods: [
      { method: 'POST', path: '/post/publish/creator_info/query/', summary: 'Query creator disclosure & privacy options', scope: 'video.publish' },
      { method: 'POST', path: '/post/publish/video/init/', summary: 'Initialize watermark-free Direct Post upload', scope: 'video.publish' },
      { method: 'POST', path: '/post/publish/status/fetch/', summary: 'Poll upload & audit processing status', scope: 'video.publish' },
    ],
  },
  linkedin: {
    id: 'linkedin',
    label: 'LinkedIn',
    vendor: 'LinkedIn Marketing & Community API',
    apiBase: 'https://api.linkedin.com/rest',
    authEndpoint: 'https://www.linkedin.com/oauth/v2/authorization',
    docsUrl: 'https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api',
    minimalScopes: ['openid', 'profile', 'w_member_social', 'w_organization_social'],
    pkceRecommended: false,
    webhookSupported: true,
    complianceNote: 'Official REST API publishing & organization mentions only; zero automated connection spam.',
    envGroups: {
      clientIdVar: 'LINKEDIN_CLIENT_ID',
      clientSecretVar: 'LINKEDIN_CLIENT_SECRET',
      redirectUriVar: 'LINKEDIN_REDIRECT_URI',
    },
    sampleMethods: [
      { method: 'POST', path: '/posts', summary: 'Publish approved org or member post', scope: 'w_organization_social' },
      { method: 'GET', path: '/socialActions/{urn}/comments', summary: 'Read public post comments for inbox', scope: 'w_organization_social' },
      { method: 'POST', path: '/socialActions/{urn}/comments', summary: 'Reply to comment inside audited spine', scope: 'w_organization_social' },
    ],
  },
  x: {
    id: 'x',
    label: 'X (Twitter)',
    vendor: 'X API v2',
    apiBase: 'https://api.x.com/2',
    authEndpoint: 'https://twitter.com/i/oauth2/authorize',
    docsUrl: 'https://docs.x.com/x-api/introduction',
    minimalScopes: ['tweet.read', 'tweet.write', 'users.read', 'offline.access'],
    pkceRecommended: true,
    webhookSupported: false,
    complianceNote: 'OAuth 2.0 PKCE user-context tokens only; zero automated follow/like/repost loops.',
    envGroups: {
      clientIdVar: 'X_CLIENT_ID',
      clientSecretVar: 'X_CLIENT_SECRET',
      redirectUriVar: 'X_REDIRECT_URI',
    },
    sampleMethods: [
      { method: 'GET', path: '/users/me', summary: 'Read authenticated creator handle & profile', scope: 'users.read' },
      { method: 'POST', path: '/tweets', summary: 'Publish scheduled post or reply to mention', scope: 'tweet.write' },
      { method: 'GET', path: '/users/{id}/mentions', summary: 'Fetch user-initiated mentions for inbox', scope: 'tweet.read' },
    ],
  },
};

function isEnvSet(name?: string): boolean {
  if (!name) return false;
  const val = process.env[name];
  return typeof val === 'string' && val.trim().length > 0 && !val.trim().startsWith('MY_');
}

function getDefaultRedirectUri(platform: Platform): string {
  const spec = PLATFORM_PROVIDERS[platform];
  const explicit = process.env[spec.envGroups.redirectUriVar]?.trim();
  if (explicit) return explicit;
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl && !appUrl.startsWith('MY_')) {
    return `${appUrl}/api/oauth/callback/${platform}`;
  }
  return `http://localhost:3000/api/oauth/callback/${platform}`;
}

export function getPlatformReadiness(platform: Platform) {
  const spec = PLATFORM_PROVIDERS[platform];
  const clientIdConfigured = isEnvSet(spec.envGroups.clientIdVar);
  const clientSecretConfigured = isEnvSet(spec.envGroups.clientSecretVar);
  const extraConfigured = spec.envGroups.extraVar ? isEnvSet(spec.envGroups.extraVar) : false;
  const redirectConfigured = isEnvSet(spec.envGroups.redirectUriVar) || isEnvSet('APP_URL');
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
      oauthReady,
    },
    callbackPreview: getDefaultRedirectUri(platform),
    // Return variable names strictly from server readiness endpoint only (never values, never in browser bundle).
    missingEnvCount: [
      !clientIdConfigured,
      !clientSecretConfigured,
      spec.envGroups.extraVar ? !extraConfigured : false,
    ].filter(Boolean).length,
  };
}

export function getAllPlatformReadiness() {
  return (Object.keys(PLATFORM_PROVIDERS) as Platform[]).map(getPlatformReadiness);
}

export function getGlobalEnvReadiness() {
  return {
    metaOauth: isEnvSet('META_APP_ID') && isEnvSet('META_APP_SECRET'),
    youtubeOauth: isEnvSet('GOOGLE_CLIENT_ID') && isEnvSet('GOOGLE_CLIENT_SECRET'),
    youtubeApiKey: isEnvSet('YOUTUBE_API_KEY'),
    tiktokOauth: isEnvSet('TIKTOK_CLIENT_KEY') && isEnvSet('TIKTOK_CLIENT_SECRET'),
    linkedinOauth: isEnvSet('LINKEDIN_CLIENT_ID') && isEnvSet('LINKEDIN_CLIENT_SECRET'),
    xOauth: isEnvSet('X_CLIENT_ID') && isEnvSet('X_CLIENT_SECRET'),
    stripeBilling: isEnvSet('STRIPE_SECRET_KEY') && isEnvSet('STRIPE_WEBHOOK_SECRET'),
    metaWebhookSecret: isEnvSet('META_APP_SECRET'),
    vaultKey: (() => {
      const b64 = process.env.TOKEN_VAULT_KEY?.trim();
      if (!b64) return false;
      try {
        return Buffer.from(b64, 'base64').length === 32;
      } catch {
        return false;
      }
    })(),
    geminiModeration: isEnvSet('GEMINI_API_KEY'),
    appUrl: isEnvSet('APP_URL'),
  };
}

export function buildOAuthAuthorizeUrl(params: {
  platform: Platform;
  redirectUri?: string;
  requestedScopes?: string[];
}): {
  platform: Platform;
  configured: boolean;
  authorizationUrl: string;
  redirectUri: string;
  scopes: string[];
  state: string;
  pkceChallenge: string | null;
  pkceMethod: 'S256' | null;
  note: string;
} {
  const spec = PLATFORM_PROVIDERS[params.platform];
  const rawClientId = process.env[spec.envGroups.clientIdVar]?.trim();
  const configured = isEnvSet(spec.envGroups.clientIdVar) && isEnvSet(spec.envGroups.clientSecretVar);
  const clientId = configured && rawClientId ? rawClientId : `<${spec.envGroups.clientIdVar}>`;
  const rawRedirect = params.redirectUri?.trim();
  let redirectUri = getDefaultRedirectUri(params.platform);
  if (rawRedirect) {
    try {
      const parsedRedirect = new URL(rawRedirect);
      if (parsedRedirect.protocol !== 'http:' && parsedRedirect.protocol !== 'https:') {
        throw new Error('OAuth redirectUri must use http or https protocol.');
      }
      redirectUri = parsedRedirect.toString();
    } catch (err) {
      throw err instanceof Error ? err : new Error('Invalid OAuth redirectUri.');
    }
  }

  // Enforce minimal allowlisted scopes (never allow arbitrary escalation)
  const requested =
    params.requestedScopes && params.requestedScopes.length > 0
      ? params.requestedScopes.filter((s) => spec.minimalScopes.includes(s))
      : spec.minimalScopes;
  const scopes = requested.length > 0 ? requested : spec.minimalScopes;

  const state = crypto.randomBytes(16).toString('hex');
  const verifier = spec.pkceRecommended ? crypto.randomBytes(32).toString('base64url') : null;
  const pkceChallenge = verifier
    ? crypto.createHash('sha256').update(verifier).digest('base64url')
    : null;

  const url = new URL(spec.authEndpoint);
  if (params.platform === 'tiktok') {
    url.searchParams.set('client_key', clientId);
  } else {
    url.searchParams.set('client_id', clientId);
  }
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', params.platform === 'tiktok' ? scopes.join(',') : scopes.join(' '));
  url.searchParams.set('state', state);

  if (params.platform === 'youtube') {
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
  }
  if (pkceChallenge) {
    url.searchParams.set('code_challenge', pkceChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }

  return {
    platform: params.platform,
    configured,
    authorizationUrl: url.toString(),
    redirectUri,
    scopes,
    state,
    pkceChallenge,
    pkceMethod: pkceChallenge ? 'S256' : null,
    note: configured
      ? 'OAuth credentials detected in server environment. Ready for live authorization redirect.'
      : 'Preview URL generated with placeholder client identifier. Configure server environment secrets before launching live OAuth.',
  };
}

export async function lookupYouTubeChannelPublic(handleOrId: string): Promise<{
  live: boolean;
  configured: boolean;
  status: number;
  data?: unknown;
  reason: string;
}> {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey || apiKey.startsWith('MY_')) {
    return {
      live: false,
      configured: false,
      status: 200,
      reason: 'YouTube API key is not configured in server environment secrets. Add it server-side to execute live read-only YouTube Data API v3 lookups.',
    };
  }
  const clean = handleOrId.trim();
  const isChannelId = /^UC[a-zA-Z0-9_-]{20,26}$/.test(clean);
  const url = new URL('https://www.googleapis.com/youtube/v3/channels');
  url.searchParams.set('part', 'snippet,statistics');
  if (isChannelId) {
    url.searchParams.set('id', clean);
  } else {
    url.searchParams.set('forHandle', clean.replace(/^@/, ''));
  }
  url.searchParams.set('key', apiKey);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const payload = await response.json();
  return {
    live: true,
    configured: true,
    status: response.status,
    data: payload,
    reason: response.ok
      ? 'Live read-only response from YouTube Data API v3.'
      : 'YouTube Data API v3 returned an error response.',
  };
}
