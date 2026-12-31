import React, { useState } from 'react';
import { Check, Pencil, Play, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import type { AutomationRule, Organization, Platform, QuotaUsage, SocialAccount } from '../lib/types';
import { createDocInOrg, deleteDocInOrg, getTodayPtClient, updateDocInOrg, upsertQuotaBucket } from '../lib/workspaceData';

interface FilterResponse {
  normalizedText: string;
  stage: string;
  decision: 'approved' | 'rejected' | 'quarantined';
  confidence: number;
  score: number;
  matchedTerms: string[];
  reason: string;
  llmUsed: boolean;
  llmModel: string | null;
}

interface AutomationExecuteResponse {
  executed: boolean;
  matched: boolean;
  eventId: string;
  triggerEventId: string;
  targetCommentId: string;
  signatureValid: boolean;
  normalizedText: string;
  matchedKeyword: string | null;
  matchedRule: AutomationRule | null;
  contactPayload: {
    displayName: string;
    platform: Platform;
    source: 'comment_trigger' | 'dm_trigger';
    triggerEventId: string;
    externalUserId: string;
    lastMessage: string;
  } | null;
  filterResult: {
    decision: 'approved' | 'rejected' | 'quarantined';
    confidence: number;
    stage: string;
    reason: string;
    llmUsed: boolean;
  } | null;
  windowCheck: { allowed: boolean; rule: string; reason: string } | null;
  quotaCheck: { allowed: boolean; afterUsed: number; limit: number; reason: string } | null;
  canDispatch: boolean;
  externalCommentId: string;
  incidentPayload: { invariantId: string; message: string } | null;
  summary: string;
}

interface Props {
  org: Organization;
  uid: string;
  accounts: SocialAccount[];
  rules: AutomationRule[];
  quotaUsage: QuotaUsage[];
  geminiConfigured: boolean;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function RulesFilterView({
  org,
  uid,
  accounts,
  rules,
  quotaUsage,
  geminiConfigured,
  onNotify,
}: Props) {
  // Rule Builder
  const [ruleName, setRuleName] = useState('');
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [triggerType, setTriggerType] = useState<'comment_keyword' | 'dm_keyword'>('comment_keyword');
  const [keywordsStr, setKeywordsStr] = useState('pricing, quote');
  const [actionType, setActionType] = useState<'reply_comment' | 'private_reply' | 'create_lead'>('private_reply');
  const [replyTemplate, setReplyTemplate] = useState(
    'Thanks for your message! Here is the workspace plan overview you requested.',
  );

  // Content Filter Chain Lab
  const [sampleText, setSampleText] = useState('Check out our V0TE b0t / auto vote package today!');
  const [useGemini, setUseGemini] = useState(false);
  const [testing, setTesting] = useState(false);
  const [filterResult, setFilterResult] = useState<FilterResponse | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);

  // Full End-to-End Live Automation Runner
  const [simPlatform, setSimPlatform] = useState<Platform>('instagram');
  const [simTriggerType, setSimTriggerType] = useState<'comment_keyword' | 'dm_keyword'>('comment_keyword');
  const [simAuthor, setSimAuthor] = useState('Jordan Avery');
  const [simMessage, setSimMessage] = useState('Hey! Can I get PR1C1NG for the agency plan?');
  const [simAgeHours, setSimAgeHours] = useState(1);
  const [simAutoDeal, setSimAutoDeal] = useState(true);
  const [simUseGemini, setSimUseGemini] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [execResult, setExecResult] = useState<AutomationExecuteResponse | null>(null);

  // Inline Rule Editing
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editKeywords, setEditKeywords] = useState('');
  const [editTemplate, setEditTemplate] = useState('');

  const dayPt = getTodayPtClient();
  const ytDefaultUsed = quotaUsage.find((q) => q.bucket === 'default' && q.dayPt === dayPt)?.unitsUsed ?? 0;

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    const keywords = keywordsStr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 15);
    if (!ruleName.trim() || keywords.length === 0 || !replyTemplate.trim()) {
      onNotify('Provide rule name, at least one keyword, and a reply template.', 'err');
      return;
    }
    try {
      await createDocInOrg(
        org.id,
        'automationRules',
        'rule',
        {
          name: ruleName.trim().slice(0, 120),
          platform,
          triggerType,
          keywords,
          actionType,
          replyTemplate: replyTemplate.trim().slice(0, 1000),
          enabled: true,
          createdBy: uid,
        },
        ['createdAt'],
      );
      setRuleName('');
      onNotify('Automation rule saved and active for incoming events.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save rule.', 'err');
    }
  }

  async function handleRunFilter() {
    setTesting(true);
    setFilterError(null);
    setFilterResult(null);
    try {
      const res = await fetch('/api/filter/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: sampleText, useLlm: useGemini }),
      });
      const data = (await res.json()) as FilterResponse & { error?: string };
      if (!res.ok) {
        setFilterError(data.error || 'Filter evaluation failed.');
        return;
      }
      setFilterResult(data);
    } catch {
      setFilterError('Could not reach filter service.');
    } finally {
      setTesting(false);
    }
  }

  async function handleExecuteLiveAutomation(e: React.FormEvent) {
    e.preventDefault();
    if (!simMessage.trim() || !simAuthor.trim()) {
      onNotify('Enter an author name and incoming message.', 'err');
      return;
    }
    setExecuting(true);
    setExecResult(null);
    try {
      const safeAgeHours = Number.isFinite(simAgeHours)
        ? Math.min(720, Math.max(0, simAgeHours))
        : 0.5;
      const res = await fetch('/api/automations/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: simPlatform,
          triggerType: simTriggerType,
          authorName: simAuthor.trim(),
          messageText: simMessage.trim(),
          eventAgeHours: safeAgeHours,
          currentYoutubeUsedDefault: ytDefaultUsed,
          useGeminiReview: simUseGemini,
          rules,
        }),
      });
      const data = (await res.json()) as AutomationExecuteResponse & { error?: string };
      if (!res.ok) {
        onNotify(data.error || 'Automation execution failed.', 'err');
        return;
      }
      setExecResult(data);

      // Log incoming signed webhook event
      await createDocInOrg(
        org.id,
        'webhookLogs',
        'wh',
        {
          platform: simPlatform,
          eventId: data.eventId,
          signatureValid: data.signatureValid,
          httpStatus: data.signatureValid ? 200 : 401,
          summary: data.summary.slice(0, 500),
          authorName: simAuthor.trim().slice(0, 120),
          commentText: simMessage.trim().slice(0, 1000),
        },
        ['receivedAt'],
      );

      // If matched, persist traceable CRM contact (and optional deal)
      if (data.matched && data.contactPayload && data.matchedRule) {
        const contactId = await createDocInOrg(
          org.id,
          'crmContacts',
          'cnt',
          data.contactPayload,
          ['createdAt'],
        );

        if (!data.incidentPayload && (simAutoDeal || data.matchedRule.actionType === 'create_lead')) {
          await createDocInOrg(
            org.id,
            'crmDeals',
            'deal',
            {
              contactId,
              contactName: data.contactPayload.displayName.slice(0, 120),
              title: `${data.matchedRule.name} — ${data.contactPayload.displayName}`.slice(0, 160),
              stage: 'new',
              valueCents: 150000,
            },
            ['updatedAt'],
          );
        }

        // Write outboundActions audit row for reply rules (INV-9)
        if (data.matchedRule.actionType !== 'create_lead' && data.filterResult && data.windowCheck) {
          const matchedAcct = accounts.find((a) => a.platform === simPlatform);
          await createDocInOrg(
            org.id,
            'outboundActions',
            'act',
            {
              actionType: data.matchedRule.actionType === 'private_reply' ? 'private_reply' : 'comment_reply',
              platform: simPlatform,
              socialAccountId: matchedAcct?.id || `acc_${simPlatform}_sandbox`,
              triggerEventId: data.triggerEventId,
              targetCommentId: data.targetCommentId,
              authorName: data.contactPayload.displayName.slice(0, 120),
              messageText: data.matchedRule.replyTemplate.slice(0, 2000),
              windowAllowed: data.windowCheck.allowed,
              windowReason: data.windowCheck.reason.slice(0, 240),
              quotaCost: simPlatform === 'youtube' ? 50 : 0,
              filterStatus: data.filterResult.decision,
              filterReason: data.filterResult.reason.slice(0, 400),
              filterConfidence: data.filterResult.confidence,
              dispatchStatus: data.canDispatch
                ? 'sent'
                : data.filterResult.decision === 'quarantined'
                  ? 'queued'
                  : 'blocked',
              externalCommentId: data.externalCommentId,
            },
            ['createdAt', 'updatedAt'],
          );
        }

        if (simPlatform === 'youtube' && data.quotaCheck?.allowed && data.canDispatch) {
          await upsertQuotaBucket(org.id, 'default', data.quotaCheck.afterUsed, data.quotaCheck.limit);
        }

        if (data.incidentPayload) {
          await createDocInOrg(
            org.id,
            'incidents',
            'inc',
            {
              invariantId: data.incidentPayload.invariantId,
              message: data.incidentPayload.message,
              acknowledged: false,
            },
            ['createdAt'],
          );
        }
      }

      onNotify(data.summary, data.matched && !data.incidentPayload ? 'ok' : 'err');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Automation execution failed.', 'err');
    } finally {
      setExecuting(false);
    }
  }

  function startEdit(r: AutomationRule) {
    setEditingRuleId(r.id);
    setEditName(r.name);
    setEditKeywords(r.keywords.join(', '));
    setEditTemplate(r.replyTemplate);
  }

  async function saveEdit(ruleId: string) {
    const keywords = editKeywords
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 15);
    if (!editName.trim() || keywords.length === 0 || !editTemplate.trim()) {
      onNotify('Name, keywords, and reply template are required.', 'err');
      return;
    }
    try {
      await updateDocInOrg(
        org.id,
        'automationRules',
        ruleId,
        {
          name: editName.trim().slice(0, 120),
          keywords,
          replyTemplate: editTemplate.trim().slice(0, 1000),
        },
        false,
      );
      setEditingRuleId(null);
      onNotify('Automation rule updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update rule.', 'err');
    }
  }

  async function handleDelete(ruleId: string) {
    try {
      await deleteDocInOrg(org.id, 'automationRules', ruleId);
      onNotify('Automation rule deleted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete rule.', 'err');
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-medium text-slate-500">
          INV-1 & INV-9 · Comment & DM triggers · {rules.filter((r) => r.enabled).length} enabled rules
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Automation Engine & Filter Lab
        </h1>
      </div>

      {/* End-to-End Live Automation Runner */}
      <form
        onSubmit={(e) => void handleExecuteLiveAutomation(e)}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Live Automation Pipeline Executor (INV-1 / INV-2 / INV-5 / INV-9)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Fires a signed event against your enabled Firestore rules, persists webhook logs, CRM leads/deals, outbound audit actions, quota updates, and compliance incidents.
            </p>
          </div>
          <button
            type="submit"
            disabled={executing}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            {executing ? 'Executing...' : 'Execute Live Pipeline'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <select
            value={simPlatform}
            onChange={(e) => setSimPlatform(e.target.value as Platform)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
          >
            <option value="instagram">Instagram</option>
            <option value="facebook">Facebook</option>
            <option value="youtube">YouTube (50u quota)</option>
            <option value="tiktok">TikTok</option>
            <option value="linkedin">LinkedIn</option>
            <option value="x">X (Twitter)</option>
          </select>
          <select
            value={simTriggerType}
            onChange={(e) => setSimTriggerType(e.target.value as 'comment_keyword' | 'dm_keyword')}
            className="px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
          >
            <option value="comment_keyword">Comment Trigger</option>
            <option value="dm_keyword">DM Trigger (24h window)</option>
          </select>
          <input
            type="text"
            value={simAuthor}
            onChange={(e) => setSimAuthor(e.target.value)}
            placeholder="Author name"
            className="px-3 py-2 text-sm border border-slate-200 rounded-md"
          />
          <label className="flex items-center gap-2 px-3 py-2 text-xs text-slate-600 border border-slate-200 rounded-md bg-slate-50">
            <span className="whitespace-nowrap">Age (hrs):</span>
            <input
              type="number"
              min={0}
              max={720}
              step={0.5}
              value={simAgeHours}
              onChange={(e) => setSimAgeHours(Number(e.target.value))}
              className="w-full bg-transparent font-mono tabular-nums text-slate-900 focus:outline-none"
            />
          </label>
        </div>

        <input
          type="text"
          value={simMessage}
          onChange={(e) => setSimMessage(e.target.value)}
          placeholder="Incoming comment or DM text..."
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
        />

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>Sandbox cases:</span>
          <button
            type="button"
            onClick={() => {
              setSimPlatform('instagram');
              setSimTriggerType('comment_keyword');
              setSimAuthor('Maya Lin');
              setSimAgeHours(1);
              setSimMessage('Hey! Can I get PR1C1NG for the agency plan?');
            }}
            className="text-[#1D4ED8] hover:underline"
          >
            IG comment pass
          </button>
          <span className="text-slate-300">·</span>
          <button
            type="button"
            onClick={() => {
              setSimPlatform('instagram');
              setSimTriggerType('dm_keyword');
              setSimAuthor('Chris Vega');
              setSimAgeHours(30);
              setSimMessage('Can you share pricing for our team?');
            }}
            className="text-[#1D4ED8] hover:underline"
          >
            DM &gt;24h guard
          </button>
          <span className="text-slate-300">·</span>
          <button
            type="button"
            onClick={() => {
              setSimPlatform('youtube');
              setSimTriggerType('comment_keyword');
              setSimAuthor('Devon Park');
              setSimAgeHours(2);
              setSimMessage('Love this video! Pricing details?');
            }}
            className="text-[#1D4ED8] hover:underline"
          >
            YouTube 50u quota
          </button>
          <span className="text-slate-300">·</span>
          <button
            type="button"
            onClick={() => {
              setSimPlatform('instagram');
              setSimTriggerType('comment_keyword');
              setSimAuthor('Sam Taylor');
              setSimAgeHours(1);
              setSimMessage('Just saying nice studio lighting!');
            }}
            className="text-[#1D4ED8] hover:underline"
          >
            No keyword match
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-6 text-xs text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={simAutoDeal}
              onChange={(e) => setSimAutoDeal(e.target.checked)}
              className="rounded border-slate-300 text-[#1D4ED8]"
            />
            <span>Auto-create CRM Kanban deal on match</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={simUseGemini}
              onChange={(e) => setSimUseGemini(e.target.checked)}
              disabled={!geminiConfigured}
              className="rounded border-slate-300 text-[#1D4ED8]"
            />
            <span>Use Gemini Step 4{!geminiConfigured ? ' (not configured)' : ''}</span>
          </label>
        </div>

        {execResult && (
          <div
            className={`p-4 rounded-md border text-xs space-y-1.5 ${
              execResult.matched && !execResult.incidentPayload
                ? execResult.filterResult?.decision === 'quarantined'
                  ? 'bg-amber-50/50 border-amber-200 text-amber-900'
                  : 'bg-emerald-50/50 border-emerald-200 text-emerald-900'
                : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          >
            <p className="font-semibold">{execResult.summary}</p>
            <p className="font-mono text-slate-600">
              event={execResult.eventId} · trigger={execResult.triggerEventId} · norm="{execResult.normalizedText}"
            </p>
            {execResult.windowCheck && (
              <p>
                Window ({execResult.windowCheck.rule}): {execResult.windowCheck.reason}
              </p>
            )}
            {execResult.filterResult && (
              <p>
                Filter ({execResult.filterResult.stage}): {execResult.filterResult.reason}
              </p>
            )}
            {execResult.quotaCheck && <p>YouTube quota: {execResult.quotaCheck.reason}</p>}
            {execResult.incidentPayload && (
              <p className="text-red-700 font-medium">
                Incident logged ({execResult.incidentPayload.invariantId}): {execResult.incidentPayload.message}
              </p>
            )}
          </div>
        )}
      </form>

      {/* Rule Builder */}
      <form
        onSubmit={(e) => void handleCreateRule(e)}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
      >
        <h2 className="text-base font-semibold text-slate-900">Create Keyword Automation Rule</h2>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <input
            type="text"
            placeholder="Rule name"
            value={ruleName}
            onChange={(e) => setRuleName(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-md"
          />
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value as Platform)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
          >
            <option value="instagram">Instagram</option>
            <option value="facebook">Facebook</option>
            <option value="youtube">YouTube</option>
            <option value="tiktok">TikTok</option>
            <option value="linkedin">LinkedIn</option>
            <option value="x">X (Twitter)</option>
          </select>
          <select
            value={triggerType}
            onChange={(e) => setTriggerType(e.target.value as 'comment_keyword' | 'dm_keyword')}
            className="px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
          >
            <option value="comment_keyword">Comment keyword</option>
            <option value="dm_keyword">DM keyword (24h)</option>
          </select>
          <select
            value={actionType}
            onChange={(e) => setActionType(e.target.value as 'reply_comment' | 'private_reply' | 'create_lead')}
            className="px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
          >
            <option value="private_reply">Private Reply (7d)</option>
            <option value="reply_comment">Public Comment Reply</option>
            <option value="create_lead">Create CRM Lead Only</option>
          </select>
          <input
            type="text"
            placeholder="Keywords (comma-separated)"
            value={keywordsStr}
            onChange={(e) => setKeywordsStr(e.target.value)}
            className="px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
          />
        </div>
        <textarea
          rows={2}
          value={replyTemplate}
          onChange={(e) => setReplyTemplate(e.target.value)}
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF]"
        >
          <Plus className="w-4 h-4" />
          Save Rule
        </button>
      </form>

      {/* Active Rules List */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        {rules.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No automation rules configured yet.</div>
        ) : (
          rules.map((r) => {
            const isEditing = editingRuleId === r.id;
            return (
              <div key={r.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                {isEditing ? (
                  <div className="flex-1 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                      />
                      <input
                        type="text"
                        value={editKeywords}
                        onChange={(e) => setEditKeywords(e.target.value)}
                        className="px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={editTemplate}
                      onChange={(e) => setEditTemplate(e.target.value)}
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void saveEdit(r.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#1D4ED8] text-white rounded-md"
                      >
                        <Check className="w-3.5 h-3.5" /> Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingRuleId(null)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md"
                      >
                        <X className="w-3.5 h-3.5" /> Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">{r.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        <span className="capitalize">{r.platform}</span> · {r.triggerType.replace('_', ' ')} →{' '}
                        {r.actionType.replace('_', ' ')} · keywords:{' '}
                        <span className="font-mono text-slate-700">{r.keywords.join(', ')}</span>
                      </p>
                      <p className="text-xs text-slate-600 mt-1">{r.replyTemplate}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void updateDocInOrg(org.id, 'automationRules', r.id, { enabled: !r.enabled }, false)
                            .then(() => onNotify(`Rule ${r.enabled ? 'paused' : 'enabled'}.`))
                            .catch((err) => onNotify(err instanceof Error ? err.message : 'Update failed.', 'err'))
                        }
                        className={`px-3 py-1 text-xs font-medium rounded-md border ${
                          r.enabled
                            ? 'border-emerald-200 text-emerald-700 bg-emerald-50/50'
                            : 'border-slate-200 text-slate-500 bg-white'
                        }`}
                      >
                        {r.enabled ? 'Enabled' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(r)}
                        className="p-1.5 text-slate-400 hover:text-slate-800 rounded-md"
                        aria-label="Edit rule"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(r.id)}
                        className="p-1.5 text-slate-400 hover:text-red-700 rounded-md"
                        aria-label="Delete rule"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </section>

      {/* Content Filter Chain Lab */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Five-Stage Content Filter Chain Lab (INV-9)</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              1. NFKC + zero-width + leetspeak normalize → 2. Red-line block → 3. Local term scoring → 4. Optional Gemini review (&ge;85% confidence) → 5. Human quarantine.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleRunFilter()}
            disabled={testing}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
            {testing ? 'Evaluating...' : 'Evaluate Message'}
          </button>
        </div>

        <textarea
          rows={2}
          value={sampleText}
          onChange={(e) => setSampleText(e.target.value)}
          className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500">Presets:</span>
            <button
              type="button"
              onClick={() => setSampleText('Thanks for asking! Here is our agency workspace pricing page.')}
              className="text-[#1D4ED8] hover:underline"
            >
              Compliant reply
            </button>
            <span className="text-slate-300">·</span>
            <button
              type="button"
              onClick={() => setSampleText('DM for promo access and click our special link!')}
              className="text-[#1D4ED8] hover:underline"
            >
              Borderline quarantine
            </button>
            <span className="text-slate-300">·</span>
            <button
              type="button"
              onClick={() => setSampleText('Try our V 0 T E  b0t for instant auto-like boosts')}
              className="text-[#1D4ED8] hover:underline"
            >
              Obfuscated red-line
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={useGemini}
              onChange={(e) => setUseGemini(e.target.checked)}
              disabled={!geminiConfigured}
              className="rounded border-slate-300 text-[#1D4ED8]"
            />
            <span>Run Gemini Step 4{!geminiConfigured ? ' (not configured)' : ''}</span>
          </label>
        </div>

        {filterError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">{filterError}</div>
        )}

        {filterResult && (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-2 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={`text-xs font-semibold uppercase ${
                  filterResult.decision === 'approved'
                    ? 'text-emerald-700'
                    : filterResult.decision === 'quarantined'
                      ? 'text-amber-700'
                      : 'text-red-700'
                }`}
              >
                {filterResult.decision}
              </span>
              <span className="text-xs font-mono text-slate-600 tabular-nums">
                stage={filterResult.stage} · confidence={Math.round(filterResult.confidence * 100)}%
                {filterResult.llmUsed && filterResult.llmModel ? ` · model=${filterResult.llmModel}` : ''}
              </span>
            </div>
            <p className="text-xs text-slate-700">{filterResult.reason}</p>
            <p className="text-xs font-mono text-slate-500">Normalized: "{filterResult.normalizedText}"</p>
          </div>
        )}
      </section>
    </div>
  );
}
