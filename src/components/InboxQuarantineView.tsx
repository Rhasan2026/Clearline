import React, { useState } from 'react';
import { CheckCircle2, Download, Search, Send, UserPlus, XCircle } from 'lucide-react';
import type { Organization, OutboundAction, QuotaUsage, SocialAccount, WebhookLog } from '../lib/types';
import { createDocInOrg, getTodayPtClient, updateDocInOrg, upsertQuotaBucket } from '../lib/workspaceData';
import { buildCsv } from '../lib/csv';

interface Props {
  org: Organization;
  accounts: SocialAccount[];
  outboundActions: OutboundAction[];
  webhookLogs: WebhookLog[];
  quotaUsage?: QuotaUsage[];
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function InboxQuarantineView({
  org,
  accounts,
  outboundActions,
  webhookLogs,
  quotaUsage = [],
  onNotify,
}: Props) {
  const [tab, setTab] = useState<'quarantine' | 'actions' | 'webhooks'>('quarantine');
  const [searchQuery, setSearchQuery] = useState('');

  // Interactive Meta Window Guard tester (INV-2)
  const [msgType, setMsgType] = useState<'private_reply' | 'standard_dm' | 'comment_reply'>('private_reply');
  const [ageHours, setAgeHours] = useState(12);
  const [isPageToPage, setIsPageToPage] = useState(false);
  const [alreadyReplied, setAlreadyReplied] = useState(false);
  const [checkingWindow, setCheckingWindow] = useState(false);
  const [windowResult, setWindowResult] = useState<{ allowed: boolean; rule: string; reason: string } | null>(null);

  const quarantined = outboundActions.filter((a) => a.filterStatus === 'quarantined');
  const q = searchQuery.trim().toLowerCase();
  const filteredQuarantined = q
    ? quarantined.filter(
        (a) =>
          a.messageText.toLowerCase().includes(q) ||
          a.triggerEventId.toLowerCase().includes(q) ||
          a.authorName.toLowerCase().includes(q) ||
          a.platform.toLowerCase().includes(q) ||
          a.filterReason.toLowerCase().includes(q),
      )
    : quarantined;
  const filteredActions = q
    ? outboundActions.filter(
        (a) =>
          a.messageText.toLowerCase().includes(q) ||
          a.triggerEventId.toLowerCase().includes(q) ||
          a.authorName.toLowerCase().includes(q) ||
          a.platform.toLowerCase().includes(q),
      )
    : outboundActions;
  const filteredWebhooks = q
    ? webhookLogs.filter(
        (w) =>
          w.eventId.toLowerCase().includes(q) ||
          w.summary.toLowerCase().includes(q) ||
          w.authorName.toLowerCase().includes(q) ||
          w.platform.toLowerCase().includes(q),
      )
    : webhookLogs;

  async function handleQuarantineDecision(action: OutboundAction, decision: 'approved' | 'rejected') {
    if (action.dispatchStatus === 'sent') {
      onNotify('This action has already been dispatched and is locked in the audit log.', 'err');
      return;
    }
    if (decision === 'approved' && !action.windowAllowed) {
      onNotify(
        `Cannot dispatch: Window Guard rejected this item (${action.windowReason || 'outside allowed window'}).`,
        'err',
      );
      return;
    }

    let ytNextUsed: number | null = null;
    let ytLimit = 10000;
    if (decision === 'approved' && action.platform === 'youtube' && action.actionType === 'comment_reply') {
      const dayPt = getTodayPtClient();
      const usedDefault = quotaUsage.find((b) => b.bucket === 'default' && b.dayPt === dayPt)?.unitsUsed ?? 0;
      try {
        const qRes = await fetch('/api/guards/quota', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            method: 'comments.insert',
            callsCount: 1,
            currentUsedDefault: usedDefault,
            currentUsedSearch: 0,
            currentUsedVideosInsert: 0,
          }),
        });
        const qData = (await qRes.json()) as { allowed: boolean; afterUsed: number; limit: number; reason: string; error?: string };
        if (!qRes.ok || !qData.allowed) {
          onNotify(qData.error || qData.reason, 'err');
          return;
        }
        ytNextUsed = qData.afterUsed;
        ytLimit = qData.limit;
      } catch {
        onNotify('Could not verify YouTube daily quota before releasing reply.', 'err');
        return;
      }
    }

    try {
      const extId =
        decision === 'approved' ? `ext_rel_${action.platform}_${Date.now().toString(36)}` : '';
      await updateDocInOrg(org.id, 'outboundActions', action.id, {
        filterStatus: decision,
        filterReason:
          decision === 'approved'
            ? 'Manually approved from Human Quarantine Queue (INV-9 Step 5).'
            : 'Manually rejected from Human Quarantine Queue (INV-9 Step 5).',
        dispatchStatus: decision === 'approved' ? 'sent' : 'blocked',
        externalCommentId: extId,
      });
      if (ytNextUsed !== null) {
        await upsertQuotaBucket(org.id, 'default', ytNextUsed, ytLimit);
      }
      onNotify(
        decision === 'approved'
          ? `Approved and dispatched (${extId}).`
          : 'Rejected and permanently blocked from dispatch.',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update quarantine status.', 'err');
    }
  }

  async function handleWindowTest() {
    if (!Number.isFinite(ageHours) || ageHours < 0 || ageHours > 720) {
      onNotify('Enter a valid age between 0 and 720 hours.', 'err');
      return;
    }
    setCheckingWindow(true);
    try {
      const pastIso = new Date(Date.now() - ageHours * 3600000).toISOString();
      const res = await fetch('/api/guards/window', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messageType: msgType,
          commentCreatedAtIso: pastIso,
          lastUserMessageAtIso: pastIso,
          isPageToPage,
          alreadyReplied,
        }),
      });
      const data = (await res.json()) as { allowed: boolean; rule: string; reason: string; error?: string };
      if (!res.ok) {
        onNotify(data.error || 'Window check failed.', 'err');
        return;
      }
      setWindowResult(data);
    } catch {
      onNotify('Could not reach Meta Window Guard service.', 'err');
    } finally {
      setCheckingWindow(false);
    }
  }

  async function handleSimulateQuarantineItem() {
    try {
      const igAccount = accounts.find((a) => a.platform === 'instagram') || accounts[0];
      await createDocInOrg(
        org.id,
        'outboundActions',
        'act',
        {
          actionType: 'comment_reply',
          platform: igAccount?.platform || 'instagram',
          socialAccountId: igAccount?.id || 'acc_sandbox_ig',
          triggerEventId: `trg_${Date.now().toString(36)}`,
          targetCommentId: `cmt_${Date.now().toString(36)}`,
          authorName: 'Sam Rivera',
          messageText: 'DM for promo details and our seasonal discount code!',
          windowAllowed: true,
          windowReason: 'Public comment reply tied to user-initiated event.',
          quotaCost: 0,
          filterStatus: 'quarantined',
          filterReason: 'Borderline sensitive score (0.35): matched dm for promo — awaiting human review.',
          filterConfidence: 0.65,
          dispatchStatus: 'queued',
          externalCommentId: '',
        },
        ['createdAt', 'updatedAt'],
      );
      onNotify('Added borderline message to the Human Quarantine Queue.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to queue message.', 'err');
    }
  }

  function handleExportCsv() {
    const csv = buildCsv([
      ['Platform', 'Type', 'Trigger ID', 'Author', 'Filter Status', 'Dispatch Status', 'External ID', 'Message'],
      ...outboundActions.map((a) => [
        a.platform,
        a.actionType,
        a.triggerEventId,
        a.authorName,
        a.filterStatus,
        a.dispatchStatus,
        a.externalCommentId,
        a.messageText,
      ]),
    ]);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `clearline-outbound-audit-${getTodayPtClient()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    onNotify('Outbound audit CSV exported.');
  }

  async function handleConvertToDeal(item: OutboundAction) {
    try {
      const contactId = await createDocInOrg(
        org.id,
        'crmContacts',
        'cnt',
        {
          platform: item.platform,
          externalUserId: item.targetCommentId || '',
          displayName: (item.authorName || 'Social Contact').slice(0, 120),
          source:
            item.actionType === 'comment_reply' || item.actionType === 'private_reply'
              ? 'comment_trigger'
              : 'manual',
          triggerEventId: item.triggerEventId,
          lastMessage: item.messageText.slice(0, 500),
        },
        ['createdAt'],
      );
      await createDocInOrg(
        org.id,
        'crmDeals',
        'deal',
        {
          contactId,
          contactName: (item.authorName || 'Social Contact').slice(0, 120),
          title: `${item.platform} inquiry — ${item.authorName || 'Lead'}`.slice(0, 160),
          stage: 'new',
          valueCents: 200000,
        },
        ['updatedAt'],
      );
      onNotify(`Created traceable CRM contact & deal from ${item.authorName || 'conversation'}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to convert to CRM deal.', 'err');
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Live Firestore sync · {quarantined.length} awaiting human review
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Unified Inbox & Quarantine
          </h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {outboundActions.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              Export Audit CSV
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSimulateQuarantineItem()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            Queue Borderline Reply
          </button>
        </div>
      </div>

      {/* Meta Window Guard Tester (INV-2) */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Meta Messaging Window Guard (INV-2)</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Verifies the 24-hour standard DM window and the 7-day, single-use, non-cross-Page Private Reply rule.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleWindowTest()}
            disabled={checkingWindow}
            className="px-4 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {checkingWindow ? 'Checking...' : 'Check Window'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Message Type</span>
            <select
              value={msgType}
              onChange={(e) => setMsgType(e.target.value as 'private_reply' | 'standard_dm' | 'comment_reply')}
              className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
            >
              <option value="private_reply">Private Reply (7d limit)</option>
              <option value="standard_dm">Standard DM (24h window)</option>
              <option value="comment_reply">Public Comment Reply</option>
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Hours Since Event</span>
            <input
              type="number"
              min={0}
              max={720}
              value={ageHours}
              onChange={(e) => setAgeHours(Number(e.target.value))}
              className="mt-1 w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-md"
            />
          </label>
          <label className="inline-flex items-center gap-2 text-sm text-slate-700 pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={isPageToPage}
              onChange={(e) => setIsPageToPage(e.target.checked)}
              className="rounded border-slate-300 text-[#1D4ED8]"
            />
            <span>Cross-Page reply</span>
          </label>
          <label className="inline-flex items-center gap-2 text-sm text-slate-700 pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={alreadyReplied}
              onChange={(e) => setAlreadyReplied(e.target.checked)}
              className="rounded border-slate-300 text-[#1D4ED8]"
            />
            <span>Already replied once</span>
          </label>
        </div>

        {windowResult && (
          <div
            className={`px-4 py-3 rounded-md border text-sm ${
              windowResult.allowed
                ? 'bg-emerald-50/50 border-emerald-200 text-emerald-900'
                : 'bg-red-50/50 border-red-200 text-red-900'
            }`}
          >
            <span className="font-semibold uppercase text-xs mr-2">
              {windowResult.allowed ? 'ALLOWED' : 'BLOCKED'}
            </span>
            <span className="font-mono text-xs">{windowResult.rule}</span> — {windowResult.reason}
          </div>
        )}
      </section>

      {/* Tabbed Inbox Panels */}
      <section className="bg-white border border-slate-200 rounded-lg">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md w-fit">
            <button
              type="button"
              onClick={() => setTab('quarantine')}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
                tab === 'quarantine' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Quarantine ({quarantined.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('actions')}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
                tab === 'actions' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Outbound Audit ({outboundActions.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('webhooks')}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
                tab === 'webhooks' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Webhook Logs ({webhookLogs.length})
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by ID, author, text..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
            />
          </div>
        </div>

        {tab === 'quarantine' && (
          <div className="divide-y divide-slate-200">
            {filteredQuarantined.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {quarantined.length === 0
                  ? 'No quarantined messages awaiting human review. Only Approve / Reject controls can release quarantined items (INV-9).'
                  : 'No quarantined messages match your filter.'}
              </div>
            ) : (
              filteredQuarantined.map((item) => (
                <div key={item.id} className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-slate-500">
                      <span className="font-medium text-slate-800 capitalize">{item.platform}</span> ·{' '}
                      {item.actionType.replace('_', ' ')} · to {item.authorName} ·{' '}
                      <span className="font-mono">trigger={item.triggerEventId}</span>
                    </p>
                    <p className="mt-1.5 text-sm font-medium text-slate-900">{item.messageText}</p>
                    <p className="mt-1 text-xs text-amber-800">{item.filterReason}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleConvertToDeal(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      To CRM
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleQuarantineDecision(item, 'approved')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-md hover:bg-emerald-800 whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve & Send
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleQuarantineDecision(item, 'rejected')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 whitespace-nowrap shrink-0"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'actions' && (
          <div className="overflow-x-auto">
            {filteredActions.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No matching outbound actions found.
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-6 whitespace-nowrap">Type</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Trigger ID</th>
                    <th className="py-2.5 px-4">Message</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Filter</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Dispatch</th>
                    <th className="py-2.5 px-6 text-right whitespace-nowrap">CRM</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {filteredActions.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-6 whitespace-nowrap font-medium text-slate-800 capitalize">
                        {a.platform} · {a.actionType.replace('_', ' ')}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">{a.triggerEventId}</td>
                      <td className="py-3 px-4 text-slate-700 max-w-xs truncate">{a.messageText}</td>
                      <td
                        className={`py-3 px-4 font-semibold uppercase whitespace-nowrap ${
                          a.filterStatus === 'approved'
                            ? 'text-emerald-700'
                            : a.filterStatus === 'quarantined'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {a.filterStatus}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-700 whitespace-nowrap">
                        {a.dispatchStatus}
                        {a.externalCommentId ? ` · ${a.externalCommentId}` : ''}
                      </td>
                      <td className="py-3 px-6 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleConvertToDeal(a)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap"
                        >
                          <UserPlus className="w-3 h-3" />
                          To CRM
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'webhooks' && (
          <div className="overflow-x-auto">
            {filteredWebhooks.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No matching webhook logs found.
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-6 whitespace-nowrap">Event ID</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">HTTP</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Signature</th>
                    <th className="py-2.5 px-6">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {filteredWebhooks.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-6 font-mono text-slate-700 whitespace-nowrap">{w.eventId}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">{w.httpStatus}</td>
                      <td
                        className={`py-3 px-4 font-semibold uppercase whitespace-nowrap ${
                          w.signatureValid ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {w.signatureValid ? 'valid' : 'invalid'}
                      </td>
                      <td className="py-3 px-6 text-slate-700">{w.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
