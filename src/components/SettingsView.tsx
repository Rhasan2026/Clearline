import React, { useEffect, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { Copy, Download, KeyRound, Plus, ShieldCheck, Trash2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { auth } from '../lib/firebase';
import { formatProviderName, mapAuthError } from '../lib/authErrors';
import type {
  AutomationRule,
  ComplianceIncident,
  CrmContact,
  CrmDeal,
  HrmAttendance,
  HrmEmployee,
  HrmTask,
  MemberRole,
  Organization,
  OrgMember,
  OutboundAction,
  QuotaUsage,
  ScheduledPost,
  SocialAccount,
  WebhookLog,
} from '../lib/types';
import {
  createDocInOrg,
  deleteDocInOrg,
  getTodayPtClient,
  updateDocInOrg,
  updateOrgSettings,
} from '../lib/workspaceData';

interface Props {
  org: Organization;
  currentUid: string;
  userEmail?: string;
  userEmailVerified?: boolean;
  userProviders?: string[];
  members: OrgMember[];
  incidents: ComplianceIncident[];
  accounts: SocialAccount[];
  posts: ScheduledPost[];
  rules: AutomationRule[];
  contacts: CrmContact[];
  deals: CrmDeal[];
  employees: HrmEmployee[];
  attendance: HrmAttendance[];
  tasks: HrmTask[];
  outboundActions: OutboundAction[];
  webhookLogs: WebhookLog[];
  quotaUsage: QuotaUsage[];
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function SettingsView({
  org,
  currentUid,
  userEmail = '',
  userEmailVerified = false,
  userProviders = [],
  members,
  incidents,
  accounts,
  posts,
  rules,
  contacts,
  deals,
  employees,
  attendance,
  tasks,
  outboundActions,
  webhookLogs,
  quotaUsage,
  onNotify,
}: Props) {
  const [sendingReset, setSendingReset] = useState(false);
  const [orgName, setOrgName] = useState(org.name);
  const [savingName, setSavingName] = useState(false);

  const [incidentInv, setIncidentInv] = useState('INV-2');
  const [incidentMsg, setIncidentMsg] = useState('');
  const [loggingIncident, setLoggingIncident] = useState(false);

  const [runtimeHealth, setRuntimeHealth] = useState<{
    dayPt: string;
    capabilities: {
      geminiModerationConfigured: boolean;
      metaSecretConfigured: boolean;
      vaultKeyConfigured: boolean;
    };
    envReadiness?: {
      metaOauth: boolean;
      youtubeOauth: boolean;
      youtubeApiKey: boolean;
      tiktokOauth: boolean;
      linkedinOauth: boolean;
      xOauth: boolean;
      stripeBilling: boolean;
      metaWebhookSecret: boolean;
      vaultKey: boolean;
      geminiModeration: boolean;
      appUrl: boolean;
    };
  } | null>(null);

  useEffect(() => {
    setOrgName(org.name);
  }, [org.name]);

  useEffect(() => {
    void fetch('/api/health')
      .then((r) => {
        if (!r.ok) throw new Error('Health check unavailable');
        return r.json();
      })
      .then((d) => setRuntimeHealth(d))
      .catch(() => setRuntimeHealth(null));
  }, []);

  async function handleSaveOrgName(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = orgName.trim();
    if (trimmed.length < 2) {
      onNotify('Organization name must be at least 2 characters.', 'err');
      return;
    }
    setSavingName(true);
    try {
      await updateOrgSettings(org.id, { name: trimmed.slice(0, 120) });
      onNotify('Organization settings updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update organization.', 'err');
    } finally {
      setSavingName(false);
    }
  }

  async function handleRoleChange(member: OrgMember, role: MemberRole) {
    try {
      await updateDocInOrg(org.id, 'members', member.id, { role }, false);
      onNotify(`Updated ${member.displayName}'s role to ${role}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update member role.', 'err');
    }
  }

  async function handleRemoveMember(member: OrgMember) {
    if (member.uid === org.ownerUid) {
      onNotify('Workspace owner cannot be removed.', 'err');
      return;
    }
    try {
      await deleteDocInOrg(org.id, 'members', member.id);
      onNotify(`Removed ${member.displayName} from workspace.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to remove member.', 'err');
    }
  }

  async function handleLogIncident(e: React.FormEvent) {
    e.preventDefault();
    if (!incidentMsg.trim()) {
      onNotify('Enter an incident summary before logging.', 'err');
      return;
    }
    setLoggingIncident(true);
    try {
      await createDocInOrg(
        org.id,
        'incidents',
        'inc',
        {
          invariantId: incidentInv,
          message: incidentMsg.trim().slice(0, 500),
          acknowledged: false,
        },
        ['createdAt'],
      );
      setIncidentMsg('');
      onNotify('Compliance incident recorded.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to record incident.', 'err');
    } finally {
      setLoggingIncident(false);
    }
  }

  async function handleAckIncident(incident: ComplianceIncident) {
    try {
      await updateDocInOrg(
        org.id,
        'incidents',
        incident.id,
        { acknowledged: !incident.acknowledged },
        false,
      );
      onNotify(incident.acknowledged ? 'Incident reopened.' : 'Incident acknowledged.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update incident.', 'err');
    }
  }

  function handleExportWorkspaceJson() {
    const safeAccounts = accounts.map((a) => ({
      id: a.id,
      platform: a.platform,
      displayName: a.displayName,
      scopes: a.scopes,
      status: a.status,
      connectionMode: a.connectionMode,
      tokenKeyVersion: a.tokenKeyVersion,
    }));
    const payload = {
      exportedAt: new Date().toISOString(),
      organization: {
        id: org.id,
        name: org.name,
        subscriptionTier: org.subscriptionTier,
        tiktokAuditState: org.tiktokAuditState,
        accountLimit: org.accountLimit,
        seatLimit: org.seatLimit,
      },
      members: members.map((m) => ({ displayName: m.displayName, email: m.email, role: m.role })),
      socialAccounts: safeAccounts,
      scheduledPosts: posts,
      automationRules: rules,
      crmContacts: contacts,
      crmDeals: deals,
      hrmEmployees: employees,
      hrmAttendance: attendance,
      hrmTasks: tasks,
      outboundActions,
      webhookLogs,
      quotaUsage,
      incidents,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `clearline-export-${org.id}-${getTodayPtClient()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    onNotify('Full workspace JSON backup exported (ciphertext excluded).');
  }

  async function handleCopyOrgId() {
    try {
      await navigator.clipboard.writeText(org.id);
      onNotify(`Copied Org ID: ${org.id}`);
    } catch {
      onNotify(`Org ID: ${org.id}`);
    }
  }

  async function handleSendPasswordReset() {
    if (!userEmail) {
      onNotify('No email address found for the current account.', 'err');
      return;
    }
    setSendingReset(true);
    try {
      await sendPasswordResetEmail(auth, userEmail);
      onNotify(`Password reset email sent to ${userEmail}.`);
    } catch (err) {
      onNotify(mapAuthError(err), 'err');
    } finally {
      setSendingReset(false);
    }
  }

  const hasPasswordProvider = userProviders.includes('password');

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 tabular-nums">
            <span>
              Org ID: <span className="font-mono text-slate-700">{org.id}</span>
            </span>
            <button
              type="button"
              onClick={() => void handleCopyOrgId()}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-50"
              aria-label="Copy Org ID"
            >
              <Copy className="w-3 h-3" />
              Copy
            </button>
            <span aria-hidden="true">·</span>
            <span>
              {members.length} / {org.seatLimit} seats
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Workspace Settings & Team
          </h1>
        </div>
        <button
          type="button"
          onClick={handleExportWorkspaceJson}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          Export Workspace JSON
        </button>
      </div>

      {/* Organization Profile & Compliance Defaults */}
      <form
        onSubmit={(e) => void handleSaveOrgName(e)}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Organization Profile</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Changes persist directly to Firestore and reflect across all workspace members.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 capitalize">
            Tier: {org.subscriptionTier} · {org.accountLimit} accounts
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <label className="block md:col-span-2">
            <span className="text-xs font-medium text-slate-600">Workspace Display Name</span>
            <input
              type="text"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              maxLength={120}
              className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
            />
          </label>
          <button
            type="submit"
            disabled={savingName}
            className="px-4 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            {savingName ? 'Saving...' : 'Save Organization Name'}
          </button>
        </div>

        <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-slate-900">TikTok Direct Post Audit State (INV-4)</p>
            <p className="text-xs text-slate-600">
              While unaudited, posts are strictly locked to <span className="font-mono">SELF_ONLY</span> privacy.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              void updateOrgSettings(org.id, {
                tiktokAuditState: org.tiktokAuditState === 'unaudited' ? 'audited' : 'unaudited',
              })
                .then(() =>
                  onNotify(
                    `TikTok audit state changed to ${org.tiktokAuditState === 'unaudited' ? 'AUDITED' : 'UNAUDITED'}.`,
                  ),
                )
                .catch((err) => onNotify(err instanceof Error ? err.message : 'Update failed.', 'err'))
            }
            className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            Current: <span className="font-mono font-semibold">{org.tiktokAuditState.toUpperCase()}</span>
          </button>
        </div>
      </form>

      {/* Account & Sign-In Methods */}
      {userEmail && (
        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#1D4ED8]" />
              <h2 className="text-base font-semibold text-slate-900">Account & Sign-In Methods</h2>
            </div>
            <span
              className={`text-[11px] font-semibold uppercase whitespace-nowrap ${
                userEmailVerified ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {userEmailVerified ? 'Verified email' : 'Unverified email'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md">
              <p className="text-xs font-medium text-slate-500">Signed-in email</p>
              <p className="mt-1 text-sm font-medium text-slate-900 break-all">{userEmail}</p>
            </div>
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md">
              <p className="text-xs font-medium text-slate-500">Linked sign-in providers</p>
              <p className="mt-1 text-sm font-medium text-slate-900">
                {userProviders.length > 0
                  ? userProviders.map((pid) => formatProviderName(pid)).join(' · ')
                  : 'Firebase Auth'}
              </p>
            </div>
          </div>

          {hasPasswordProvider && (
            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100">
              <p className="text-xs text-slate-600">
                Signed in with Email &amp; Password. Request a secure reset link to change your password.
              </p>
              <button
                type="button"
                disabled={sendingReset}
                onClick={() => void handleSendPasswordReset()}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {sendingReset ? 'Sending...' : 'Send password reset email'}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Server Runtime Configuration Check (boolean flags only — zero secrets exposed) */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
          <h2 className="text-base font-semibold text-slate-900">Server Environment Readiness</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          {[
            {
              label: 'AES-256-GCM Vault Key',
              ok: runtimeHealth?.capabilities.vaultKeyConfigured ?? false,
              note: runtimeHealth?.capabilities.vaultKeyConfigured
                ? 'Configured in server environment secrets'
                : 'Using ephemeral session key (configure server vault secret for persistent decryption)',
            },
            {
              label: 'Meta Webhook Secret',
              ok: runtimeHealth?.capabilities.metaSecretConfigured ?? false,
              note: runtimeHealth?.capabilities.metaSecretConfigured
                ? 'Configured in server environment secrets'
                : 'Using ephemeral session HMAC key (configure server webhook secret for live webhooks)',
            },
            {
              label: 'Gemini Step 4 Moderation',
              ok: runtimeHealth?.capabilities.geminiModerationConfigured ?? false,
              note: runtimeHealth?.capabilities.geminiModerationConfigured
                ? 'Server-side review enabled'
                : 'Deterministic rules active (configure server AI secret to enable LLM review)',
            },
            {
              label: 'Meta OAuth (IG & Facebook)',
              ok: runtimeHealth?.envReadiness?.metaOauth ?? false,
              note: runtimeHealth?.envReadiness?.metaOauth
                ? 'Ready for live Meta Graph authorization'
                : 'Sandbox vault active — add Meta app credentials on server for live OAuth',
            },
            {
              label: 'YouTube Data API v3',
              ok: (runtimeHealth?.envReadiness?.youtubeOauth || runtimeHealth?.envReadiness?.youtubeApiKey) ?? false,
              note: runtimeHealth?.envReadiness?.youtubeOauth
                ? 'OAuth ready with PT-day quota tracking'
                : runtimeHealth?.envReadiness?.youtubeApiKey
                  ? 'Read-only lookup key ready — add Google OAuth credentials for publishing'
                  : 'Sandbox quota active — add Google/YouTube server credentials for live API',
            },
            {
              label: 'TikTok Direct Post OAuth',
              ok: runtimeHealth?.envReadiness?.tiktokOauth ?? false,
              note: runtimeHealth?.envReadiness?.tiktokOauth
                ? 'Ready (pre-audit orgs remain locked to SELF_ONLY)'
                : 'Sandbox vault active — add TikTok app credentials on server for live OAuth',
            },
            {
              label: 'LinkedIn Community API',
              ok: runtimeHealth?.envReadiness?.linkedinOauth ?? false,
              note: runtimeHealth?.envReadiness?.linkedinOauth
                ? 'Ready for official REST API publishing'
                : 'Sandbox vault active — add LinkedIn app credentials on server for live OAuth',
            },
            {
              label: 'X (Twitter) API v2',
              ok: runtimeHealth?.envReadiness?.xOauth ?? false,
              note: runtimeHealth?.envReadiness?.xOauth
                ? 'Ready for OAuth 2.0 PKCE publishing'
                : 'Sandbox vault active — add X app credentials on server for live OAuth',
            },
            {
              label: 'Stripe Seat Billing (INV-0.3)',
              ok: runtimeHealth?.envReadiness?.stripeBilling ?? false,
              note: runtimeHealth?.envReadiness?.stripeBilling
                ? 'Configured for live software-only billing webhooks'
                : 'Plan entitlements persisted in Firestore — add Stripe server secrets for live checkout',
            },
          ].map((item) => (
            <div key={item.label} className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-900">{item.label}</p>
                <span className={`text-[11px] font-semibold uppercase whitespace-nowrap ${item.ok ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {item.ok ? 'env set' : 'sandbox'}
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{item.note}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Team Members & RBAC */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Team Members & Roles</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {members.length} of {org.seatLimit} licensed seats active
            </p>
          </div>
        </div>
        {members.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No members loaded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-6">Member</th>
                  <th className="py-2.5 px-4">Email</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {members.map((m) => {
                  const isOwner = m.uid === org.ownerUid;
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-6 font-medium text-slate-900 whitespace-nowrap">
                        {m.displayName}
                        {m.uid === currentUid && <span className="ml-2 text-xs font-normal text-slate-500">(you)</span>}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{m.email}</td>
                      <td className="py-3 px-4">
                        <select
                          value={m.role}
                          disabled={isOwner}
                          onChange={(e) => void handleRoleChange(m, e.target.value as MemberRole)}
                          className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md disabled:bg-slate-100 disabled:text-slate-600"
                        >
                          <option value="owner">owner</option>
                          <option value="manager">manager</option>
                          <option value="agent">agent</option>
                          <option value="hr">hr</option>
                          <option value="client">client</option>
                        </select>
                      </td>
                      <td className="py-3 px-6 text-right">
                        {isOwner ? (
                          <span className="text-xs text-slate-400">Primary owner</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleRemoveMember(m)}
                            className="p-1.5 text-slate-400 hover:text-red-700 rounded-md"
                            aria-label={`Remove ${m.displayName}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Compliance Incidents Audit Log */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Compliance Incidents Log</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Immutable audit entries for invariant alerts and operator acknowledgements.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleLogIncident(e)} className="p-5 bg-slate-50 border-b border-slate-200 grid grid-cols-1 md:grid-cols-5 gap-3 items-center">
          <select
            value={incidentInv}
            onChange={(e) => setIncidentInv(e.target.value)}
            className="px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-md"
          >
            <option value="INV-0.1">INV-0.1</option>
            <option value="INV-0.2">INV-0.2</option>
            <option value="INV-1">INV-1</option>
            <option value="INV-2">INV-2</option>
            <option value="INV-3">INV-3</option>
            <option value="INV-4">INV-4</option>
            <option value="INV-5">INV-5</option>
            <option value="INV-6">INV-6</option>
            <option value="INV-9">INV-9</option>
            <option value="INV-10">INV-10</option>
          </select>
          <input
            type="text"
            value={incidentMsg}
            onChange={(e) => setIncidentMsg(e.target.value)}
            placeholder="Describe compliance event or operator note..."
            className="md:col-span-3 px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
          />
          <button
            type="submit"
            disabled={loggingIncident}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Log Event
          </button>
        </form>

        {incidents.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No compliance incidents logged for this organization.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {incidents.map((inc) => (
              <div key={inc.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  {inc.acknowledged ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-semibold text-slate-700">{inc.invariantId}</p>
                    <p className="text-sm text-slate-800 mt-0.5">{inc.message}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleAckIncident(inc)}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {inc.acknowledged ? 'Reopen' : 'Acknowledge'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
