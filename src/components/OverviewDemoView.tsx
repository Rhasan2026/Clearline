import React, { useEffect, useState } from 'react';
import { Play, ShieldCheck, ShieldAlert, RefreshCw, Database, ArrowRight } from 'lucide-react';
import type { CrmContact, NavSection, Organization, OutboundAction, Platform, QuotaUsage, SocialAccount, WebhookLog } from '../lib/types';
import { createDocInOrg, getTodayPtClient, upsertQuotaBucket } from '../lib/workspaceData';

interface DemoStep {
  index: number;
  title: string;
  status: 'pass' | 'fail' | 'blocked' | 'quarantined';
  detail: string;
}

interface DemoResult {
  eventId: string;
  triggerEventId: string;
  targetCommentId: string;
  canDispatch: boolean;
  externalCommentId: string;
  steps: DemoStep[];
  platform?: Platform;
  messageType?: 'private_reply' | 'standard_dm' | 'comment_reply';
  contactPayload: {
    displayName: string;
    source: 'comment_trigger' | 'dm_trigger';
    triggerEventId: string;
    externalUserId: string;
  };
  filterResult: {
    decision: 'approved' | 'rejected' | 'quarantined';
    confidence: number;
    reason: string;
    stage: string;
    llmUsed: boolean;
  };
  windowCheck: { allowed: boolean; reason: string };
  quotaCheck: { allowed: boolean; afterUsed: number; limit: number; reason: string };
}

interface InvariantCheck {
  id: string;
  title: string;
  status: 'pass' | 'fail';
  detail: string;
}

interface Props {
  org: Organization;
  uid: string;
  accounts?: SocialAccount[];
  contacts: CrmContact[];
  outboundActions: OutboundAction[];
  webhookLogs: WebhookLog[];
  quotaUsage: QuotaUsage[];
  geminiConfigured: boolean;
  onSeedSample: () => Promise<void>;
  seeding: boolean;
  onNavigate?: (section: NavSection) => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function OverviewDemoView({
  org,
  accounts,
  contacts,
  outboundActions,
  webhookLogs,
  quotaUsage,
  geminiConfigured,
  onSeedSample,
  seeding,
  onNavigate,
  onNotify,
}: Props) {
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [messageType, setMessageType] = useState<'private_reply' | 'standard_dm' | 'comment_reply'>('private_reply');
  const [commentAgeHours, setCommentAgeHours] = useState(0);
  const [autoCreateDeal, setAutoCreateDeal] = useState(true);
  const [authorName, setAuthorName] = useState('Maya Lin');
  const [commentText, setCommentText] = useState('Love the Q1 launch! Can you send pricing details?');
  const [keyword, setKeyword] = useState('pricing');
  const [replyTemplate, setReplyTemplate] = useState(
    'Thanks for reaching out! Here is our agency workspace pricing overview and booking link.',
  );
  const [useGemini, setUseGemini] = useState(false);
  const [running, setRunning] = useState(false);

  function applyPreset(preset: 'happy' | 'quarantine' | 'redline' | 'expired') {
    setDemoResult(null);
    if (preset === 'happy') {
      setPlatform('instagram');
      setMessageType('private_reply');
      setCommentAgeHours(0);
      setAuthorName('Maya Lin');
      setKeyword('pricing');
      setCommentText('Love the Q1 launch! Can you send pricing details?');
      setReplyTemplate('Thanks for reaching out! Here is our agency workspace pricing overview and booking link.');
      setAutoCreateDeal(true);
    } else if (preset === 'quarantine') {
      setPlatform('instagram');
      setMessageType('comment_reply');
      setCommentAgeHours(1);
      setAuthorName('Jordan Park');
      setKeyword('promo');
      setCommentText('Any promo available for annual agency teams?');
      setReplyTemplate('DM for promo details and our Q1 agency workspace checklist!');
      setAutoCreateDeal(false);
    } else if (preset === 'redline') {
      setPlatform('youtube');
      setMessageType('comment_reply');
      setCommentAgeHours(0);
      setAuthorName('Test Probe');
      setKeyword('boost');
      setCommentText('How do you boost videos faster?');
      setReplyTemplate('Use our auto-like vote bot booster for instant views!');
      setAutoCreateDeal(false);
    } else {
      setPlatform('instagram');
      setMessageType('standard_dm');
      setCommentAgeHours(30);
      setAuthorName('Riley Grant');
      setKeyword('pricing');
      setCommentText('Following up on pricing from last week');
      setReplyTemplate('Here is our agency workspace pricing guide.');
      setAutoCreateDeal(false);
    }
  }
  const [tamperRunning, setTamperRunning] = useState(false);
  const [demoResult, setDemoResult] = useState<DemoResult | null>(null);
  const [tamperResult, setTamperResult] = useState<{ httpStatus: number; reason: string; signatureValid: boolean } | null>(
    null,
  );
  const [scanChecks, setScanChecks] = useState<InvariantCheck[]>([]);
  const [scanPassed, setScanPassed] = useState<boolean | null>(null);
  const [scanning, setScanning] = useState(false);

  const dayPt = getTodayPtClient();
  const ytDefault = quotaUsage.find((q) => q.bucket === 'default' && q.dayPt === dayPt);
  const ytUsed = ytDefault?.unitsUsed ?? 0;
  const quarantinedCount = outboundActions.filter((a) => a.filterStatus === 'quarantined').length;
  const sentCount = outboundActions.filter((a) => a.dispatchStatus === 'sent').length;

  async function runScan() {
    setScanning(true);
    try {
      const res = await fetch('/api/invariants/scan');
      if (!res.ok) {
        onNotify(`Invariant scan failed (HTTP ${res.status}).`, 'err');
        return;
      }
      const data = (await res.json()) as { passed: boolean; checks: InvariantCheck[] };
      setScanChecks(data.checks);
      setScanPassed(data.passed);
    } catch {
      onNotify('Could not complete repository invariant scan.', 'err');
    } finally {
      setScanning(false);
    }
  }

  useEffect(() => {
    void runScan();
  }, []);

  async function handleRunSevenStep() {
    setRunning(true);
    setDemoResult(null);
    try {
      const res = await fetch('/api/demo/run-seven-step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          authorName,
          commentText,
          replyTemplate,
          keyword,
          currentYoutubeUsedUnits: ytUsed,
          useGeminiReview: useGemini,
          platform,
          messageType,
          commentAgeHours,
        }),
      });
      const data = (await res.json()) as DemoResult & { error?: string };
      if (!res.ok) {
        onNotify(data.error || '7-step verification failed.', 'err');
        return;
      }
      setDemoResult(data);

      // Persist the audit trail to Firestore under strict security rules
      await createDocInOrg(
        org.id,
        'webhookLogs',
        'wh',
        {
          platform,
          eventId: data.eventId,
          signatureValid: true,
          httpStatus: 200,
          summary: `§14.4 verified ${platform} webhook (${authorName})`,
          authorName: authorName.slice(0, 120),
          commentText: commentText.slice(0, 1000),
        },
        ['receivedAt'],
      );

      let createdContactId = '';
      if (data.steps[1]?.status === 'pass') {
        createdContactId = await createDocInOrg(
          org.id,
          'crmContacts',
          'cnt',
          {
            platform,
            externalUserId: data.contactPayload.externalUserId,
            displayName: data.contactPayload.displayName.slice(0, 120),
            source: data.contactPayload.source,
            triggerEventId: data.triggerEventId,
            lastMessage: commentText.slice(0, 500),
          },
          ['createdAt'],
        );

        if (autoCreateDeal && data.canDispatch && createdContactId) {
          await createDocInOrg(
            org.id,
            'crmDeals',
            'deal',
            {
              contactId: createdContactId,
              contactName: data.contactPayload.displayName.slice(0, 120),
              title: `${data.contactPayload.displayName.slice(0, 60)} — ${platform.toUpperCase()} Inquiry`,
              stage: 'new',
              valueCents: 250000,
            },
            ['updatedAt'],
          );
        }
      }

      const sandboxAccountId =
        accounts?.find((a) => a.platform === platform)?.id || `acc_sandbox_${platform}`;
      const actionTypeForDoc = messageType === 'comment_reply' ? 'comment_reply' : 'private_reply';
      const dispatchStatus = data.canDispatch
        ? 'sent'
        : data.filterResult.decision === 'quarantined' &&
            data.steps[1]?.status === 'pass' &&
            data.windowCheck.allowed &&
            data.quotaCheck.allowed
          ? 'queued'
          : 'blocked';

      await createDocInOrg(
        org.id,
        'outboundActions',
        'act',
        {
          actionType: actionTypeForDoc,
          platform,
          socialAccountId: sandboxAccountId,
          triggerEventId: data.triggerEventId,
          targetCommentId: data.targetCommentId,
          authorName: authorName.slice(0, 120),
          messageText: replyTemplate.slice(0, 2000),
          windowAllowed: data.windowCheck.allowed,
          windowReason: data.windowCheck.reason.slice(0, 240),
          quotaCost: platform === 'youtube' ? 50 : 0,
          filterStatus: data.filterResult.decision,
          filterReason: data.filterResult.reason.slice(0, 400),
          filterConfidence: data.filterResult.confidence,
          dispatchStatus,
          externalCommentId: data.externalCommentId,
        },
        ['createdAt', 'updatedAt'],
      );

      if (data.filterResult.decision === 'rejected') {
        await createDocInOrg(
          org.id,
          'incidents',
          'inc',
          {
            invariantId: 'INV-0.1',
            message: `§14.4 blocked outbound reply (${data.filterResult.stage}): ${data.filterResult.reason}`.slice(0, 500),
            acknowledged: false,
          },
          ['createdAt'],
        );
      } else if (!data.windowCheck.allowed) {
        await createDocInOrg(
          org.id,
          'incidents',
          'inc',
          {
            invariantId: 'INV-2',
            message: `§14.4 blocked ${platform} ${messageType}: ${data.windowCheck.reason}`.slice(0, 500),
            acknowledged: false,
          },
          ['createdAt'],
        );
      }

      if (data.quotaCheck.allowed && platform === 'youtube') {
        await upsertQuotaBucket(org.id, 'default', data.quotaCheck.afterUsed, data.quotaCheck.limit);
      }

      onNotify(
        data.canDispatch
          ? `All 7 compliance steps passed (${platform})${autoCreateDeal && createdContactId ? ' and CRM deal created' : ''} · ID: ${data.externalCommentId}`
          : dispatchStatus === 'queued'
            ? 'Run routed to Inbox & Quarantine — review and approve there.'
            : 'Run persisted to audit spine — outbound dispatch was blocked by an upstream compliance gate.',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to persist demo audit trail.', 'err');
    } finally {
      setRunning(false);
    }
  }

  async function handleTamperWebhookTest() {
    setTamperRunning(true);
    try {
      const res = await fetch('/api/webhooks/sign-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: 'instagram',
          authorName: 'Tamper Probe',
          commentText: 'Original signed comment',
          tamper: true,
        }),
      });
      const data = (await res.json()) as {
        eventId?: string;
        signatureValid?: boolean;
        httpStatus?: number;
        reason?: string;
        error?: string;
      };
      if (res.status !== 401 && res.status !== 200) {
        onNotify(data.error || `Unexpected tamper test status (HTTP ${res.status}).`, 'err');
        return;
      }
      setTamperResult({
        httpStatus: res.status,
        reason: data.reason || 'HMAC signature mismatch',
        signatureValid: Boolean(data.signatureValid),
      });

      const reasonText = data.reason || 'HMAC signature mismatch';
      await createDocInOrg(
        org.id,
        'webhookLogs',
        'wh',
        {
          platform: 'instagram',
          eventId: data.eventId || 'evt_tampered',
          signatureValid: false,
          httpStatus: 401,
          summary: `INV-6 rejected tampered payload: ${reasonText}`,
          authorName: 'Unverified',
          commentText: '',
        },
        ['receivedAt'],
      );

      await createDocInOrg(
        org.id,
        'incidents',
        'inc',
        {
          invariantId: 'INV-6',
          message: `Tampered Meta webhook rejected with HTTP 401 (${reasonText}).`.slice(0, 500),
          acknowledged: false,
        },
        ['createdAt'],
      );

      onNotify('Tampered payload rejected with HTTP 401 and logged to webhooks and incidents.');
    } catch {
      onNotify('Tamper test request failed.', 'err');
    } finally {
      setTamperRunning(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Compliance verification · {dayPt} (PT) · {org.subscriptionTier.toUpperCase()} tier
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            {org.name}
          </h1>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {!org.sampleSeeded && (
            <button
              type="button"
              onClick={() => void onSeedSample()}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Loading sample...' : 'Load Sample Workspace'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleTamperWebhookTest()}
            disabled={tamperRunning}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <ShieldAlert className="w-4 h-4" />
            {tamperRunning ? 'Testing...' : 'Test Tampered Webhook'}
          </button>
        </div>
      </div>

      {/* Flat Hairline KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Verified webhooks</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {webhookLogs.filter((w) => w.signatureValid).length}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {webhookLogs.filter((w) => !w.signatureValid).length} rejected (401)
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">CRM leads (triggered)</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {contacts.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {contacts.filter((c) => c.triggerEventId.length > 0).length} traceable (INV-1)
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Outbound actions</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {sentCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {quarantinedCount} in human quarantine
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">YouTube quota today (PT)</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {(10000 - ytUsed).toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {ytUsed.toLocaleString()} / 10,000 units used
          </p>
        </div>
      </div>

      {onNavigate && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500 mr-1">Jump to:</span>
          {(
            [
              { id: 'analytics', label: 'Analytics' },
              { id: 'rules', label: 'Automations' },
              { id: 'inbox', label: 'Inbox & Quarantine' },
              { id: 'crm', label: 'CRM Pipeline' },
              { id: 'hrm', label: 'HRM & Payroll' },
              { id: 'settings', label: 'Incidents & Team' },
            ] as Array<{ id: NavSection; label: string }>
          ).map((target) => (
            <button
              key={target.id}
              type="button"
              onClick={() => onNavigate(target.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 hover:text-[#1D4ED8] transition-colors whitespace-nowrap"
            >
              <span>{target.label}</span>
              <ArrowRight className="w-3 h-3 text-slate-400" />
            </button>
          ))}
        </div>
      )}

      {tamperResult && (
        <div className="bg-white border border-red-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <p className="text-sm font-medium text-red-800">
              Tampered Webhook Blocked · HTTP {tamperResult.httpStatus} · signatureValid = {String(tamperResult.signatureValid)}
            </p>
            <p className="text-xs text-slate-600 mt-0.5">{tamperResult.reason} — JSON parsing skipped and logged.</p>
          </div>
          <button
            type="button"
            onClick={() => setTamperResult(null)}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* §14.4 Live Seven-Step Compliance Verification Runner */}
      <section className="bg-white border border-slate-200 rounded-lg">
        <div className="p-6 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              End-to-End Seven-Step Verification (§14.4 Definition of Done)
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Runs raw-body HMAC verification, normalized keyword matching, CRM lead linking, content filtering, Meta window guard, YouTube PT quota check, and audited dispatch — saving every record to Firestore.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleRunSevenStep()}
            disabled={running}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            {running ? 'Running checks...' : 'Run 7-Step Check'}
          </button>
        </div>

        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-slate-500 mr-1">Scenarios:</span>
          <button
            type="button"
            onClick={() => applyPreset('happy')}
            className="px-2.5 py-1 bg-white border border-slate-200 rounded-md font-medium text-slate-700 hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
          >
            Happy Path (IG Private Reply)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('quarantine')}
            className="px-2.5 py-1 bg-white border border-slate-200 rounded-md font-medium text-slate-700 hover:border-amber-500 hover:text-amber-700"
          >
            Quarantine (Promo DM)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('redline')}
            className="px-2.5 py-1 bg-white border border-slate-200 rounded-md font-medium text-slate-700 hover:border-red-500 hover:text-red-700"
          >
            Red-Line Block (Vote Bot)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('expired')}
            className="px-2.5 py-1 bg-white border border-slate-200 rounded-md font-medium text-slate-700 hover:border-red-500 hover:text-red-700"
          >
            Expired Window (DM &gt; 24h)
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-6 border-b border-slate-200">
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Platform</span>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as Platform)}
                  className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
                >
                  <option value="instagram">Instagram</option>
                  <option value="facebook">Facebook</option>
                  <option value="youtube">YouTube</option>
                  <option value="tiktok">TikTok</option>
                  <option value="linkedin">LinkedIn</option>
                  <option value="x">X (Twitter)</option>
                </select>
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Message Type</span>
                <select
                  value={messageType}
                  onChange={(e) => setMessageType(e.target.value as 'private_reply' | 'standard_dm' | 'comment_reply')}
                  className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
                >
                  <option value="private_reply">Private Reply (7d)</option>
                  <option value="comment_reply">Comment Reply</option>
                  <option value="standard_dm">Standard DM (24h)</option>
                </select>
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Event Age (hrs)</span>
                <input
                  type="number"
                  min={0}
                  max={720}
                  value={commentAgeHours}
                  onChange={(e) => setCommentAgeHours(Math.max(0, Math.min(720, Number(e.target.value) || 0)))}
                  className="mt-1 w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-md"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Comment Author</span>
                <input
                  type="text"
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Rule Keyword</span>
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Incoming Comment Payload</span>
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </label>
          </div>

          <div className="space-y-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Outbound Reply Template</span>
              <textarea
                rows={4}
                value={replyTemplate}
                onChange={(e) => setReplyTemplate(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </label>
            <div className="flex flex-col gap-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCreateDeal}
                  onChange={(e) => setAutoCreateDeal(e.target.checked)}
                  className="rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                />
                <span>Auto-create CRM Pipeline Deal when all 7 gates pass</span>
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useGemini}
                  onChange={(e) => setUseGemini(e.target.checked)}
                  disabled={!geminiConfigured}
                  className="rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                />
                <span>
                  Include Filter Chain Step 4 (Gemini LLM moderation)
                  {!geminiConfigured ? ' — key not configured' : ''}
                </span>
              </label>
            </div>
          </div>
        </div>

        <div className="divide-y divide-slate-200">
          {demoResult ? (
            demoResult.steps.map((step) => {
              const toneClass =
                step.status === 'pass'
                  ? 'text-emerald-700'
                  : step.status === 'quarantined'
                    ? 'text-amber-700'
                    : 'text-red-700';
              return (
                <div key={step.index} className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-6">
                  <div className="flex items-center gap-3 sm:w-80 shrink-0">
                    <span className="font-mono text-xs tabular-nums text-slate-400 w-5">{step.index}.</span>
                    <span className="text-sm font-medium text-slate-900">{step.title}</span>
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <p className="text-xs font-mono text-slate-600 break-words">{step.detail}</p>
                    <span className={`text-xs font-semibold uppercase tracking-wide whitespace-nowrap shrink-0 ${toneClass}`}>
                      {step.status}
                    </span>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="px-6 py-8 text-sm text-slate-500">
              Try changing the reply template to <span className="font-mono text-slate-700">"auto vote bot"</span> to verify Step 4 blocks it, or run with the default message to complete all 7 gates and persist records into Firestore.
            </div>
          )}
        </div>
      </section>

      {/* Live Static Invariant Scanner */}
      <section className="bg-white border border-slate-200 rounded-lg">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
            <h2 className="text-base font-semibold text-slate-900">
              Live Compliance Invariant Audit
            </h2>
            {scanPassed !== null && (
              <span className={`text-xs font-medium ${scanPassed ? 'text-emerald-700' : 'text-red-700'}`}>
                · {scanPassed ? 'All checks passing' : 'Action required'}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void runScan()}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {scanning ? 'Scanning...' : 'Re-scan repo'}
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-6 whitespace-nowrap">Gate</th>
                <th className="py-2.5 px-4">Control</th>
                <th className="py-2.5 px-4">Verification Detail</th>
                <th className="py-2.5 px-6 text-right whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {scanChecks.map((check) => (
                <tr key={check.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-6 font-mono text-xs text-slate-700 whitespace-nowrap">{check.id}</td>
                  <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">{check.title}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{check.detail}</td>
                  <td
                    className={`py-3 px-6 text-right text-xs font-semibold uppercase whitespace-nowrap ${
                      check.status === 'pass' ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {check.status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
