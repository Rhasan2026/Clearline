import React, { useEffect, useState } from 'react';
import { Copy, ExternalLink, Play, RefreshCw, ShieldCheck } from 'lucide-react';
import type { Platform } from '../lib/types';

interface ProviderReadiness {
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
  callbackPreview: string;
  configured: {
    clientId: boolean;
    clientSecret: boolean;
    redirectUri: boolean;
    extraConfigured: boolean;
    oauthReady: boolean;
  };
  missingEnvCount: number;
  sampleMethods: Array<{
    method: 'GET' | 'POST';
    path: string;
    summary: string;
    scope: string;
  }>;
}

interface ExplorerEndpoint {
  id: string;
  group: string;
  method: 'GET' | 'POST';
  path: string;
  title: string;
  description: string;
  defaultBody?: string;
}

const EXPLORER_ENDPOINTS: ExplorerEndpoint[] = [
  {
    id: 'health',
    group: 'Runtime & Connectors',
    method: 'GET',
    path: '/api/health',
    title: 'Runtime & Environment Readiness',
    description: 'Returns PT-day clock and boolean configuration readiness for every platform connector.',
  },
  {
    id: 'providers',
    group: 'Runtime & Connectors',
    method: 'GET',
    path: '/api/oauth/providers',
    title: 'Official OAuth Provider Directory',
    description: 'Lists Instagram, Facebook, YouTube, TikTok, LinkedIn, and X minimal scopes and readiness.',
  },
  {
    id: 'oauth-url',
    group: 'Runtime & Connectors',
    method: 'POST',
    path: '/api/oauth/authorize-url',
    title: 'Build OAuth 2.0 / PKCE Authorize URL',
    description: 'Generates a standards-compliant authorization URL using allowlisted minimal scopes only.',
    defaultBody: JSON.stringify({ platform: 'youtube' }, null, 2),
  },
  {
    id: 'yt-live',
    group: 'Runtime & Connectors',
    method: 'POST',
    path: '/api/explorer/youtube-channels',
    title: 'YouTube Data API v3 Channel Lookup',
    description: 'Server-side read-only proxy to YouTube channels endpoint when server key is configured.',
    defaultBody: JSON.stringify({ handleOrId: '@YouTubeDevelopers' }, null, 2),
  },
  {
    id: 'invariants',
    group: 'Compliance Gates',
    method: 'GET',
    path: '/api/invariants/scan',
    title: 'Run Static Invariant Scanner (12 Gates)',
    description: 'Audits the codebase live against INV-0.1 through INV-10.',
  },
  {
    id: 'filter',
    group: 'Compliance Gates',
    method: 'POST',
    path: '/api/filter/evaluate',
    title: '5-Stage Content Filter Evaluation',
    description: 'Normalizes leetspeak/Unicode, runs red-line & sensitive scoring, and optional LLM review.',
    defaultBody: JSON.stringify({ text: 'Thanks for reaching out! Here is our pricing overview.', useLlm: false }, null, 2),
  },
  {
    id: 'window',
    group: 'Compliance Gates',
    method: 'POST',
    path: '/api/guards/window',
    title: 'Meta Messaging Window Guard (INV-2)',
    description: 'Validates 24h standard DM window and single 7-day Private Reply limits.',
    defaultBody: JSON.stringify(
      {
        messageType: 'private_reply',
        commentCreatedAtIso: new Date(Date.now() - 4 * 3600000).toISOString(),
        isPageToPage: false,
        alreadyReplied: false,
      },
      null,
      2,
    ),
  },
  {
    id: 'quota',
    group: 'Compliance Gates',
    method: 'POST',
    path: '/api/guards/quota',
    title: 'YouTube PT-Day Quota Budgeter (INV-5)',
    description: 'Checks default 10,000/day pool and isolated 100/day search & videos_insert buckets.',
    defaultBody: JSON.stringify(
      {
        method: 'comments.insert',
        callsCount: 1,
        currentUsedDefault: 150,
        currentUsedSearch: 0,
        currentUsedVideosInsert: 0,
      },
      null,
      2,
    ),
  },
  {
    id: 'tiktok',
    group: 'Compliance Gates',
    method: 'POST',
    path: '/api/guards/tiktok',
    title: 'TikTok Pre-Audit & Watermark Guard (INV-3/4)',
    description: 'Enforces SELF_ONLY privacy before audit and rejects watermark/overlay flags.',
    defaultBody: JSON.stringify(
      {
        tiktokAuditState: 'unaudited',
        requestedPrivacy: 'SELF_ONLY',
        hasWatermarkOrOverlay: false,
        caption: 'Behind the scenes of our Q1 campaign calendar.',
      },
      null,
      2,
    ),
  },
  {
    id: 'vault',
    group: 'Vault & Webhooks',
    method: 'POST',
    path: '/api/vault/encrypt',
    title: 'AES-256-GCM Vault Encrypt (INV-0.2)',
    description: 'Encrypts a sample OAuth token into separate ciphertext, nonce, and auth tag fields.',
    defaultBody: JSON.stringify({ token: 'oauth_demo_token_sample_9912' }, null, 2),
  },
  {
    id: 'webhook',
    group: 'Vault & Webhooks',
    method: 'POST',
    path: '/api/webhooks/sign-test',
    title: 'HMAC-SHA256 Raw-Body Webhook Harness',
    description: 'Signs and verifies a webhook payload via constant-time timingSafeEqual.',
    defaultBody: JSON.stringify(
      {
        platform: 'instagram',
        authorName: 'Maya Lin',
        commentText: 'Can you share pricing for agency workspaces?',
        tamper: false,
      },
      null,
      2,
    ),
  },
  {
    id: 'billing',
    group: 'Governance',
    method: 'POST',
    path: '/api/billing/scan',
    title: 'Stripe Billing Metadata Scanner (INV-0.3)',
    description: 'Blocks forbidden engagement billing terms while allowing clean SaaS seat descriptions.',
    defaultBody: JSON.stringify(
      {
        items: [{ name: 'Agency Workspace', description: '25 social accounts and 10 team seats per month' }],
      },
      null,
      2,
    ),
  },
  {
    id: 'decision',
    group: 'Governance',
    method: 'POST',
    path: '/api/decision-tree/check',
    title: '§11.2 Feature Decision Tree Evaluator',
    description: 'Checks any proposed feature request against hard refusal and merge gates.',
    defaultBody: JSON.stringify({ requestText: 'Add LinkedIn scheduled posting with client approval' }, null, 2),
  },
];

interface Props {
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function ApiExplorerView({ onNotify }: Props) {
  const [providers, setProviders] = useState<ProviderReadiness[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(true);
  const [providerError, setProviderError] = useState<string | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState<Platform>('youtube');
  const [oauthPreview, setOauthPreview] = useState<{
    configured: boolean;
    authorizationUrl: string;
    redirectUri: string;
    scopes: string[];
    pkceMethod: string | null;
    note: string;
  } | null>(null);
  const [buildingUrl, setBuildingUrl] = useState(false);

  // Interactive "Try this method" REST Console
  const [selectedEndpointId, setSelectedEndpointId] = useState<string>('oauth-url');
  const [bodyText, setBodyText] = useState<string>(EXPLORER_ENDPOINTS.find((e) => e.id === 'oauth-url')?.defaultBody || '');
  const [executing, setExecuting] = useState(false);
  const [responseMeta, setResponseMeta] = useState<{ status: number; latencyMs: number; ok: boolean } | null>(null);
  const [responseJson, setResponseJson] = useState<string>('');

  const selectedEndpoint = EXPLORER_ENDPOINTS.find((e) => e.id === selectedEndpointId) || EXPLORER_ENDPOINTS[0];
  const activeProvider = providers.find((p) => p.id === selectedPlatform) || providers[0] || null;

  async function loadProviders() {
    setLoadingProviders(true);
    setProviderError(null);
    try {
      const res = await fetch('/api/oauth/providers');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { providers: ProviderReadiness[] };
      setProviders(data.providers || []);
    } catch {
      setProviderError('Could not load official platform connector readiness.');
    } finally {
      setLoadingProviders(false);
    }
  }

  useEffect(() => {
    void loadProviders();
  }, []);

  function handleSelectEndpoint(ep: ExplorerEndpoint) {
    setSelectedEndpointId(ep.id);
    setBodyText(ep.defaultBody || '');
    setResponseMeta(null);
    setResponseJson('');
  }

  async function handleBuildOAuthUrl(platformId: Platform) {
    setBuildingUrl(true);
    try {
      const res = await fetch('/api/oauth/authorize-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: platformId }),
      });
      const data = (await res.json()) as {
        configured: boolean;
        authorizationUrl: string;
        redirectUri: string;
        scopes: string[];
        pkceMethod: string | null;
        note: string;
        error?: string;
      };
      if (!res.ok) {
        onNotify(data.error || 'Could not generate OAuth URL.', 'err');
        return;
      }
      setOauthPreview(data);
      onNotify(
        data.configured
          ? `Live OAuth authorization URL built for ${platformId}.`
          : `Preview OAuth URL generated for ${platformId} (configure server env vars for live redirect).`,
      );
    } catch {
      onNotify('Failed to reach OAuth URL builder.', 'err');
    } finally {
      setBuildingUrl(false);
    }
  }

  async function handleCopyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`Copied ${label}.`);
    } catch {
      onNotify(`Unable to copy ${label} in this browser.`, 'err');
    }
  }

  async function handleExecute() {
    setExecuting(true);
    setResponseMeta(null);
    setResponseJson('');

    let parsedBody: unknown = undefined;
    if (selectedEndpoint.method === 'POST') {
      try {
        parsedBody = bodyText.trim() ? JSON.parse(bodyText) : {};
      } catch {
        setExecuting(false);
        onNotify('Request body must be valid JSON.', 'err');
        return;
      }
    }

    const start = performance.now();
    try {
      const res = await fetch(selectedEndpoint.path, {
        method: selectedEndpoint.method,
        headers: selectedEndpoint.method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
        body: selectedEndpoint.method === 'POST' ? JSON.stringify(parsedBody) : undefined,
      });
      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      const text = await res.text();
      let formatted = text;
      try {
        formatted = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        // leave plain text as-is
      }
      setResponseMeta({ status: res.status, latencyMs, ok: res.ok });
      setResponseJson(formatted);
    } catch (err) {
      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      setResponseMeta({ status: 0, latencyMs, ok: false });
      setResponseJson(err instanceof Error ? err.message : 'Network request failed.');
    } finally {
      setExecuting(false);
    }
  }

  const readyCount = providers.filter((p) => p.configured.oauthReady).length;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 tabular-nums">
            Official OAuth 2.0 Connectors · {readyCount} / {providers.length || 6} platforms env-ready · Zero bots or scraping
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            API Explorer & Platform Connectors
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadProviders()}
          disabled={loadingProviders}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loadingProviders ? 'animate-spin' : ''}`} />
          Refresh Readiness
        </button>
      </div>

      {/* 6 Official Platform Directory */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">Official Social Media API Directory</h2>
          <span className="text-xs text-slate-500">All outbound calls route through the audited server spine</span>
        </div>

        {providerError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">{providerError}</div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {providers.map((p) => {
            const isSelected = selectedPlatform === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedPlatform(p.id);
                  setOauthPreview(null);
                }}
                className={`text-left p-5 bg-white border rounded-lg transition-colors space-y-2 ${
                  isSelected ? 'border-[#1D4ED8] bg-[#EFF6FF]/40' : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">{p.label}</span>
                  <span
                    className={`text-[10px] font-semibold uppercase whitespace-nowrap ${
                      p.configured.oauthReady ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {p.configured.oauthReady ? 'env ready' : 'setup needed'}
                  </span>
                </div>
                <p className="text-xs text-slate-500">{p.vendor}</p>
                <p className="text-[11px] font-mono text-slate-600 truncate">{p.apiBase}</p>
                <div className="pt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                  <span>{p.minimalScopes.length} minimal scopes</span>
                  {p.pkceRecommended && <span>· PKCE S256</span>}
                  {p.webhookSupported && <span>· Webhooks</span>}
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Provider Detail + OAuth Authorize URL Generator */}
        {activeProvider && (
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">{activeProvider.label}</h3>
                <p className="text-xs text-slate-600 mt-0.5">{activeProvider.complianceNote}</p>
                <p className="text-xs font-mono text-slate-500 mt-1">
                  Callback URI: <span className="text-slate-800">{activeProvider.callbackPreview}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href={activeProvider.docsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
                >
                  Official Docs
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  disabled={buildingUrl}
                  onClick={() => void handleBuildOAuthUrl(activeProvider.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {buildingUrl ? 'Building...' : 'Build OAuth URL'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-4 border-t border-slate-200">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700">Allowlisted Minimal Scopes</p>
                <div className="flex flex-wrap gap-1.5">
                  {activeProvider.minimalScopes.map((scope) => (
                    <span
                      key={scope}
                      className="px-2 py-1 text-[11px] font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded"
                    >
                      {scope}
                    </span>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700">Reference Official Methods</p>
                <div className="space-y-1.5">
                  {activeProvider.sampleMethods.map((m) => (
                    <div key={`${m.method}-${m.path}`} className="text-xs flex items-start gap-2">
                      <span className="font-mono text-[10px] font-semibold text-[#1D4ED8] w-10 shrink-0 pt-0.5">
                        {m.method}
                      </span>
                      <div className="min-w-0">
                        <p className="font-mono text-slate-800 truncate">{m.path}</p>
                        <p className="text-slate-500">{m.summary}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {oauthPreview && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[11px] font-semibold uppercase ${
                      oauthPreview.configured ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {oauthPreview.configured ? 'Ready for Live Redirect' : 'Env Setup Preview URL'}
                    {oauthPreview.pkceMethod ? ` · PKCE ${oauthPreview.pkceMethod}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(oauthPreview.authorizationUrl, 'OAuth URL')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50"
                  >
                    <Copy className="w-3 h-3" />
                    Copy URL
                  </button>
                </div>
                <p className="text-xs font-mono text-slate-800 break-all">{oauthPreview.authorizationUrl}</p>
                <p className="text-xs text-slate-600">{oauthPreview.note}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Interactive "Try this method" REST API Explorer */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden h-fit">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
            <h2 className="text-sm font-semibold text-slate-900">Try Clearline Methods</h2>
            <p className="text-xs text-slate-500 mt-0.5">Select an endpoint to execute live</p>
          </div>
          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            {EXPLORER_ENDPOINTS.map((ep) => {
              const active = ep.id === selectedEndpointId;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => handleSelectEndpoint(ep)}
                  className={`w-full text-left px-4 py-3 transition-colors ${
                    active ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-mono font-semibold uppercase w-10 shrink-0 ${
                        ep.method === 'GET' ? 'text-emerald-700' : 'text-[#1D4ED8]'
                      }`}
                    >
                      {ep.method}
                    </span>
                    <span className="text-xs font-medium text-slate-900 truncate">{ep.title}</span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5 pl-12">{ep.path}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-slate-500">{selectedEndpoint.group}</p>
              <h3 className="text-base font-semibold text-slate-900 mt-0.5">{selectedEndpoint.title}</h3>
              <p className="text-xs font-mono text-slate-600 mt-1">
                <span className="font-semibold text-[#1D4ED8]">{selectedEndpoint.method}</span> {selectedEndpoint.path}
              </p>
            </div>
            <button
              type="button"
              disabled={executing}
              onClick={() => void handleExecute()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              {executing ? 'Executing...' : 'Execute'}
            </button>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">{selectedEndpoint.description}</p>

          {selectedEndpoint.method === 'POST' && (
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Request Body (JSON)</span>
              <textarea
                rows={8}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                spellCheck={false}
                className="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </label>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">Response</span>
              {responseMeta && (
                <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                  <span className={responseMeta.ok ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                    HTTP {responseMeta.status}
                  </span>
                  <span className="text-slate-500">{responseMeta.latencyMs} ms</span>
                  {responseJson && (
                    <button
                      type="button"
                      onClick={() => void handleCopyText(responseJson, 'JSON response')}
                      className="text-slate-500 hover:text-[#1D4ED8]"
                    >
                      Copy
                    </button>
                  )}
                </div>
              )}
            </div>
            <pre className="p-4 text-xs font-mono bg-slate-950 text-slate-100 rounded-md overflow-auto max-h-[380px] whitespace-pre-wrap">
              {responseJson || 'Click Execute to send a real request to the Clearline server.'}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
