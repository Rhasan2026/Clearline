import React, { useState } from 'react';
import { KeyRound, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { Organization, Platform, QuotaUsage, SocialAccount } from '../lib/types';
import {
  createDocInOrg,
  deleteDocInOrg,
  getTodayPtClient,
  PLATFORM_LABELS,
  PLATFORM_SCOPES,
  updateDocInOrg,
  updateOrgSettings,
  upsertQuotaBucket,
} from '../lib/workspaceData';

interface Props {
  org: Organization;
  uid: string;
  accounts: SocialAccount[];
  quotaUsage: QuotaUsage[];
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function AccountsVaultView({ org, uid, accounts, quotaUsage, onNotify }: Props) {
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [displayName, setDisplayName] = useState('@studio.brand');
  const [sampleToken, setSampleToken] = useState('oauth_live_sample_token_89f3a1c0');
  const [connecting, setConnecting] = useState(false);
  const [decryptPreview, setDecryptPreview] = useState<Record<string, string>>({});
  const [rotatingId, setRotatingId] = useState<string | null>(null);

  const dayPt = getTodayPtClient();
  const ytDefault = quotaUsage.find((q) => q.bucket === 'default' && q.dayPt === dayPt)?.unitsUsed ?? 0;
  const ytSearch = quotaUsage.find((q) => q.bucket === 'search' && q.dayPt === dayPt)?.unitsUsed ?? 0;
  const ytVideos = quotaUsage.find((q) => q.bucket === 'videos_insert' && q.dayPt === dayPt)?.unitsUsed ?? 0;

  async function handleConnectAccount(e: React.FormEvent) {
    e.preventDefault();
    if (accounts.length >= org.accountLimit) {
      onNotify(
        `Tier limit reached (${org.subscriptionTier.toUpperCase()} allows ${org.accountLimit} social account${org.accountLimit === 1 ? '' : 's'}). Upgrade in Billing.`,
        'err',
      );
      return;
    }
    if (sampleToken.trim().length < 4) {
      onNotify('Provide a valid OAuth token (at least 4 characters).', 'err');
      return;
    }
    setConnecting(true);
    try {
      const res = await fetch('/api/vault/encrypt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: sampleToken.trim() }),
      });
      const vault = (await res.json()) as {
        accessTokenEnc: string;
        tokenNonce: string;
        tokenAuthTag: string;
        tokenKeyVersion: number;
        error?: string;
      };
      if (!res.ok) {
        onNotify(vault.error || 'Encryption failed.', 'err');
        return;
      }

      await createDocInOrg(
        org.id,
        'socialAccounts',
        'acc',
        {
          platform,
          externalAccountId: `${platform}_${Date.now().toString(36)}`,
          displayName: displayName.trim().slice(0, 120) || `@${platform}.account`,
          accessTokenEnc: vault.accessTokenEnc,
          tokenNonce: vault.tokenNonce,
          tokenAuthTag: vault.tokenAuthTag,
          tokenKeyVersion: vault.tokenKeyVersion,
          scopes: PLATFORM_SCOPES[platform],
          status: 'active',
          connectionMode: 'oauth_sandbox',
          createdBy: uid,
        },
        ['createdAt'],
      );
      setSampleToken(`oauth_live_sample_token_${Math.random().toString(36).slice(2, 10)}`);
      onNotify(`Connected ${PLATFORM_LABELS[platform]} — token encrypted via AES-256-GCM.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to connect account.', 'err');
    } finally {
      setConnecting(false);
    }
  }

  async function handleVerifyDecrypt(acc: SocialAccount) {
    try {
      const res = await fetch('/api/vault/decrypt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessTokenEnc: acc.accessTokenEnc,
          tokenNonce: acc.tokenNonce,
          tokenAuthTag: acc.tokenAuthTag,
        }),
      });
      const data = (await res.json()) as { verified?: boolean; maskedPreview?: string; error?: string };
      if (res.ok && data.verified) {
        setDecryptPreview((prev) => ({ ...prev, [acc.id]: `Verified round-trip (${data.maskedPreview})` }));
        onNotify('AES-256-GCM decrypt round-trip verified server-side.');
      } else {
        setDecryptPreview((prev) => ({ ...prev, [acc.id]: data.error || 'reauth_required' }));
        // Persist reauth_required status in Firestore (never retry stale ciphertext — §6.3)
        await updateDocInOrg(org.id, 'socialAccounts', acc.id, { status: 'reauth_required' }, false);
        onNotify('Token decryption failed — account marked reauth_required.', 'err');
      }
    } catch {
      onNotify('Vault verification request failed.', 'err');
    }
  }

  async function handleRotateToken(acc: SocialAccount) {
    setRotatingId(acc.id);
    try {
      const freshToken = `oauth_rotated_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      const res = await fetch('/api/vault/encrypt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: freshToken }),
      });
      const vault = (await res.json()) as {
        accessTokenEnc: string;
        tokenNonce: string;
        tokenAuthTag: string;
        tokenKeyVersion: number;
        error?: string;
      };
      if (!res.ok) {
        onNotify(vault.error || 'Token rotation encryption failed.', 'err');
        return;
      }
      const nextVersion = Math.min(100, (acc.tokenKeyVersion || 1) + 1);
      await updateDocInOrg(
        org.id,
        'socialAccounts',
        acc.id,
        {
          accessTokenEnc: vault.accessTokenEnc,
          tokenNonce: vault.tokenNonce,
          tokenAuthTag: vault.tokenAuthTag,
          tokenKeyVersion: nextVersion,
          status: 'active',
        },
        false,
      );
      setDecryptPreview((prev) => ({
        ...prev,
        [acc.id]: `Rotated & re-encrypted (v${nextVersion}) — status active`,
      }));
      onNotify(`Rotated encrypted token for ${acc.displayName} (v${nextVersion}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to rotate token.', 'err');
    } finally {
      setRotatingId(null);
    }
  }

  async function handleDisconnect(acc: SocialAccount) {
    try {
      await deleteDocInOrg(org.id, 'socialAccounts', acc.id);
      onNotify(`Disconnected ${acc.displayName} and purged encrypted token envelope.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to disconnect account.', 'err');
    }
  }

  async function handleSimulateQuota(
    method: 'comments.insert' | 'search.list' | 'videos.insert',
    callsCount: number,
  ) {
    try {
      const res = await fetch('/api/guards/quota', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method,
          callsCount,
          currentUsedDefault: ytDefault,
          currentUsedSearch: ytSearch,
          currentUsedVideosInsert: ytVideos,
        }),
      });
      const data = (await res.json()) as {
        allowed: boolean;
        bucket: 'default' | 'search' | 'videos_insert';
        afterUsed: number;
        limit: number;
        reason: string;
        error?: string;
      };
      if (!res.ok) {
        onNotify(data.error || `Quota check failed (HTTP ${res.status}).`, 'err');
        return;
      }
      if (data.allowed) {
        await upsertQuotaBucket(org.id, data.bucket, data.afterUsed, data.limit);
        onNotify(data.reason);
      } else {
        onNotify(data.reason, 'err');
      }
    } catch {
      onNotify('Could not reach YouTube quota service.', 'err');
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 tabular-nums">
            INV-0.2 AES-256-GCM Token Vault · {accounts.length} / {org.accountLimit} accounts ({org.subscriptionTier.toUpperCase()})
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Connected Accounts & Quota
          </h1>
        </div>

        <button
          type="button"
          onClick={() =>
            void updateOrgSettings(org.id, {
              tiktokAuditState: org.tiktokAuditState === 'unaudited' ? 'audited' : 'unaudited',
            })
              .then(() => onNotify(`TikTok audit state updated.`))
              .catch((err) => onNotify(err instanceof Error ? err.message : 'Update failed.', 'err'))
          }
          className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          TikTok Audit: <span className="font-mono font-semibold">{org.tiktokAuditState.toUpperCase()}</span>
        </button>
      </div>

      {/* Connect OAuth Account Form */}
      <form onSubmit={(e) => void handleConnectAccount(e)} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">Connect Official OAuth Account</h2>
          <span className="text-xs text-slate-500">Plaintext token is encrypted server-side and discarded</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value as Platform)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
          >
            <option value="instagram">Instagram Business</option>
            <option value="facebook">Facebook Page</option>
            <option value="youtube">YouTube Data API v3</option>
            <option value="tiktok">TikTok Direct Post</option>
            <option value="linkedin">LinkedIn</option>
            <option value="x">X (Twitter)</option>
          </select>
          <input
            type="text"
            placeholder="Account handle / display name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-md"
          />
          <input
            type="text"
            placeholder="Sandbox OAuth token to encrypt"
            value={sampleToken}
            onChange={(e) => setSampleToken(e.target.value)}
            className="px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
          />
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Minimal scopes: <span className="font-mono text-slate-700">{PLATFORM_SCOPES[platform].join(', ')}</span>
          </p>
          <button
            type="submit"
            disabled={connecting}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            {connecting ? 'Encrypting...' : 'Encrypt & Connect'}
          </button>
        </div>
      </form>

      {/* Vaulted Accounts List */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        {accounts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No social accounts connected yet. Zero passwords or cookies are ever accepted (INV-0.2).
          </div>
        ) : (
          accounts.map((acc) => (
            <div key={acc.id} className="p-5 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    {acc.displayName} · <span className="text-slate-500 font-normal">{PLATFORM_LABELS[acc.platform]}</span>{' '}
                    <span
                      className={`ml-1.5 text-[11px] font-semibold uppercase ${
                        acc.status === 'active'
                          ? 'text-emerald-700'
                          : acc.status === 'reauth_required'
                            ? 'text-amber-700'
                            : 'text-slate-400'
                      }`}
                    >
                      {acc.status.replace('_', ' ')}
                    </span>
                  </p>
                  <p className="text-xs font-mono text-slate-500 mt-0.5 break-all">
                    ciphertext={acc.accessTokenEnc.slice(0, 28)}... · nonce={acc.tokenNonce.slice(0, 12)}... · v
                    {acc.tokenKeyVersion}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Scopes: <span className="font-mono">{acc.scopes.join(', ')}</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleVerifyDecrypt(acc)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Verify Vault
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRotateToken(acc)}
                    disabled={rotatingId === acc.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {rotatingId === acc.id ? 'Rotating...' : 'Rotate / Re-auth'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDisconnect(acc)}
                    className="p-1.5 text-slate-400 hover:text-red-700 rounded-md"
                    aria-label="Disconnect account"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              {decryptPreview[acc.id] && (
                <p
                  className={`text-xs font-mono ${
                    decryptPreview[acc.id].toLowerCase().includes('fail') ||
                    decryptPreview[acc.id].toLowerCase().includes('reauth')
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {decryptPreview[acc.id]}
                </p>
              )}
            </div>
          ))
        )}
      </section>

      {/* YouTube PT-Day Quota Budgeter (INV-5) */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">YouTube PT-Day Quota Budgeter (INV-5)</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Day boundary: <span className="font-mono">{dayPt}</span> (Midnight Pacific Time). Exceeded calls become blocked until midnight PT.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSimulateQuota('comments.insert', 1)}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              +1 reply (50 units)
            </button>
            <button
              type="button"
              onClick={() => void handleSimulateQuota('videos.insert', 1)}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              +1 video upload
            </button>
            <button
              type="button"
              onClick={() => void handleSimulateQuota('comments.insert', 201)}
              className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 whitespace-nowrap"
            >
              Test 201st reply block
            </button>
            <button
              type="button"
              onClick={() => void handleSimulateQuota('search.list', 101)}
              className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 whitespace-nowrap"
            >
              Test 101st search block
            </button>
            <button
              type="button"
              onClick={() => void handleSimulateQuota('videos.insert', 101)}
              className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 whitespace-nowrap"
            >
              Test 101st video block
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[
            { label: 'Default Pool (comments.insert = 50u)', used: ytDefault, limit: 10000 },
            { label: 'Separate Bucket: search.list', used: ytSearch, limit: 100 },
            { label: 'Separate Bucket: videos.insert', used: ytVideos, limit: 100 },
          ].map((b) => {
            const pct = Math.min(100, Math.round((b.used / b.limit) * 100));
            return (
              <div key={b.label} className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">{b.label}</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {b.used.toLocaleString()} / {b.limit.toLocaleString()}
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${pct >= 90 ? 'bg-red-600' : pct >= 70 ? 'bg-amber-600' : 'bg-[#1D4ED8]'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
