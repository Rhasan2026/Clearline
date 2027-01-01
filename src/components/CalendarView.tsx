import React, { useEffect, useState } from 'react';
import { CalendarDays, Copy, Pencil, Send, Trash2, Check, X } from 'lucide-react';
import type {
  ApprovalStatus,
  Organization,
  Platform,
  QuotaUsage,
  ScheduledPost,
  SocialAccount,
} from '../lib/types';
import {
  createDocInOrg,
  deleteDocInOrg,
  getTodayPtClient,
  updateDocInOrg,
  upsertQuotaBucket,
} from '../lib/workspaceData';

interface Props {
  org: Organization;
  uid: string;
  posts: ScheduledPost[];
  accounts: SocialAccount[];
  quotaUsage: QuotaUsage[];
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function CalendarView({ org, uid, posts, accounts, quotaUsage, onNotify }: Props) {
  const [filter, setFilter] = useState<'all' | ApprovalStatus>('all');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [accountName, setAccountName] = useState('');
  const [content, setContent] = useState('');
  const [publishAt, setPublishAt] = useState(() => `${getTodayPtClient()}T15:00`);
  const [tiktokPrivacy, setTiktokPrivacy] = useState<'SELF_ONLY' | 'PUBLIC_TO_EVERYONE' | 'MUTUAL_FOLLOW_FRIENDS'>(
    org.tiktokAuditState === 'unaudited' ? 'SELF_ONLY' : 'PUBLIC_TO_EVERYONE',
  );
  const [hasWatermark, setHasWatermark] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishingId, setPublishingId] = useState<string | null>(null);

  useEffect(() => {
    if (org.tiktokAuditState === 'unaudited') {
      setTiktokPrivacy('SELF_ONLY');
    }
  }, [org.tiktokAuditState]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editPublishAt, setEditPublishAt] = useState('');

  const platformAccounts = accounts.filter((a) => a.platform === platform);
  const activeAccount =
    platformAccounts.find((a) => a.id === selectedAccountId) || platformAccounts[0] || null;
  const filteredPosts = filter === 'all' ? posts : posts.filter((p) => p.approvalStatus === filter);

  const dayPt = getTodayPtClient();
  const ytDefaultUsed = quotaUsage.find((q) => q.bucket === 'default' && q.dayPt === dayPt)?.unitsUsed ?? 0;
  const ytVideosUsed = quotaUsage.find((q) => q.bucket === 'videos_insert' && q.dayPt === dayPt)?.unitsUsed ?? 0;

  async function createPostWithStatus(initialStatus: 'pending_client' | 'draft') {
    if (!content.trim()) {
      onNotify('Enter post copy before saving.', 'err');
      return;
    }
    if (!publishAt.trim()) {
      onNotify('Choose a publish date and time.', 'err');
      return;
    }

    if (platform === 'tiktok' && initialStatus === 'pending_client') {
      try {
        const checkRes = await fetch('/api/guards/tiktok', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tiktokAuditState: org.tiktokAuditState,
            requestedPrivacy: org.tiktokAuditState === 'unaudited' ? 'SELF_ONLY' : tiktokPrivacy,
            hasWatermarkOrOverlay: hasWatermark,
            caption: content,
          }),
        });
        const check = (await checkRes.json()) as { allowed: boolean; violations: string[]; error?: string };
        if (!checkRes.ok) {
          onNotify(check.error || 'TikTok compliance check failed.', 'err');
          return;
        }
        if (!check.allowed) {
          onNotify(check.violations.join(' '), 'err');
          return;
        }
      } catch {
        onNotify('Could not verify TikTok compliance rules.', 'err');
        return;
      }
    }

    setSaving(true);
    try {
      const resolvedLabel = activeAccount?.displayName || accountName.trim() || `@${platform}.studio`;
      await createDocInOrg(
        org.id,
        'scheduledPosts',
        'post',
        {
          socialAccountId: activeAccount?.id || `acc_${platform}_sandbox`,
          platform,
          accountName: resolvedLabel.slice(0, 120),
          content: content.trim().slice(0, 2200),
          publishAt: publishAt.trim(),
          approvalStatus: initialStatus,
          tiktokPrivacy:
            platform === 'tiktok'
              ? org.tiktokAuditState === 'unaudited'
                ? 'SELF_ONLY'
                : tiktokPrivacy
              : 'NONE',
          watermarkFreeConfirmed: !hasWatermark,
          externalPostId: '',
          createdBy: uid,
        },
        ['createdAt', 'updatedAt'],
      );
      setContent('');
      onNotify(
        initialStatus === 'draft'
          ? 'Post saved as draft in your calendar.'
          : 'Post scheduled and queued for client approval.',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save post.', 'err');
    } finally {
      setSaving(false);
    }
  }

  async function handleCreatePost(e: React.FormEvent) {
    e.preventDefault();
    await createPostWithStatus('pending_client');
  }

  async function handlePublishPost(post: ScheduledPost) {
    setPublishingId(post.id);
    try {
      // Re-verify TikTok pre-audit & no-watermark gates on publish (INV-3 / INV-4)
      if (post.platform === 'tiktok') {
        const ttRes = await fetch('/api/guards/tiktok', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tiktokAuditState: org.tiktokAuditState,
            requestedPrivacy: post.tiktokPrivacy === 'NONE' ? 'SELF_ONLY' : post.tiktokPrivacy,
            hasWatermarkOrOverlay: !post.watermarkFreeConfirmed,
            caption: post.content,
          }),
        });
        const ttCheck = (await ttRes.json()) as { allowed: boolean; violations: string[]; error?: string };
        if (!ttRes.ok) {
          onNotify(ttCheck.error || 'TikTok compliance check failed.', 'err');
          return;
        }
        if (!ttCheck.allowed) {
          onNotify(ttCheck.violations.join(' '), 'err');
          return;
        }
      }

      // Check YouTube videos.insert PT-day bucket before publish (INV-5)
      let ytNextUsed = ytVideosUsed;
      let ytLimit = 100;
      if (post.platform === 'youtube') {
        const qRes = await fetch('/api/guards/quota', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            method: 'videos.insert',
            callsCount: 1,
            currentUsedDefault: ytDefaultUsed,
            currentUsedSearch: 0,
            currentUsedVideosInsert: ytVideosUsed,
          }),
        });
        const qData = (await qRes.json()) as {
          allowed: boolean;
          afterUsed: number;
          limit: number;
          reason: string;
          error?: string;
        };
        if (!qRes.ok) {
          onNotify(qData.error || 'YouTube quota check failed.', 'err');
          return;
        }
        if (!qData.allowed) {
          onNotify(qData.reason, 'err');
          return;
        }
        ytNextUsed = qData.afterUsed;
        ytLimit = qData.limit;
      }

      // Five-stage content filter chain check before outbound dispatch (INV-9)
      const filterRes = await fetch('/api/filter/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: post.content, useLlm: false }),
      });
      const filterData = (await filterRes.json()) as {
        decision: 'approved' | 'rejected' | 'quarantined';
        reason: string;
        confidence: number;
        error?: string;
      };
      if (!filterRes.ok) {
        onNotify(filterData.error || 'Content filter evaluation failed.', 'err');
        return;
      }

      const extId =
        filterData.decision === 'approved' ? `ext_post_${post.platform}_${Date.now().toString(36)}` : '';

      // Every outbound publish flows through outboundActions (INV-9)
      await createDocInOrg(
        org.id,
        'outboundActions',
        'act',
        {
          actionType: 'publish',
          platform: post.platform,
          socialAccountId: post.socialAccountId,
          triggerEventId: `post_sched_${post.id}`,
          targetCommentId: '',
          authorName: post.accountName,
          messageText: post.content.slice(0, 2000),
          windowAllowed: true,
          windowReason: 'User-approved scheduled post (INV-1b).',
          quotaCost: post.platform === 'youtube' ? 1 : 0,
          filterStatus: filterData.decision,
          filterReason: filterData.reason.slice(0, 400),
          filterConfidence: filterData.confidence,
          dispatchStatus:
            filterData.decision === 'approved'
              ? 'sent'
              : filterData.decision === 'quarantined'
                ? 'queued'
                : 'blocked',
          externalCommentId: extId,
        },
        ['createdAt', 'updatedAt'],
      );

      if (filterData.decision === 'approved' && post.platform === 'youtube') {
        await upsertQuotaBucket(org.id, 'videos_insert', ytNextUsed, ytLimit);
      }

      await updateDocInOrg(org.id, 'scheduledPosts', post.id, {
        approvalStatus:
          filterData.decision === 'approved'
            ? 'published'
            : filterData.decision === 'quarantined'
              ? 'pending_client'
              : 'failed',
        externalPostId: extId,
      });

      onNotify(
        filterData.decision === 'approved'
          ? `Published via outboundActions spine (externalPostId: ${extId}).`
          : filterData.decision === 'quarantined'
            ? `Publish routed to Human Quarantine Queue in Inbox: ${filterData.reason}`
            : `Publish blocked by content filter: ${filterData.reason}`,
        filterData.decision === 'approved' ? 'ok' : 'err',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to publish post.', 'err');
    } finally {
      setPublishingId(null);
    }
  }

  function startEdit(post: ScheduledPost) {
    setEditingId(post.id);
    setEditContent(post.content);
    setEditPublishAt(post.publishAt);
  }

  async function saveEdit(postId: string) {
    if (!editContent.trim()) {
      onNotify('Post content cannot be empty.', 'err');
      return;
    }
    const existing = posts.find((p) => p.id === postId);
    if (existing?.platform === 'tiktok') {
      try {
        const checkRes = await fetch('/api/guards/tiktok', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tiktokAuditState: org.tiktokAuditState,
            requestedPrivacy: existing.tiktokPrivacy === 'NONE' ? 'SELF_ONLY' : existing.tiktokPrivacy,
            hasWatermarkOrOverlay: !existing.watermarkFreeConfirmed,
            caption: editContent.trim(),
          }),
        });
        const check = (await checkRes.json()) as { allowed: boolean; violations: string[]; error?: string };
        if (!checkRes.ok || !check.allowed) {
          onNotify(check.error || check.violations.join(' '), 'err');
          return;
        }
      } catch {
        onNotify('Could not verify TikTok compliance rules.', 'err');
        return;
      }
    }
    try {
      await updateDocInOrg(org.id, 'scheduledPosts', postId, {
        content: editContent.trim().slice(0, 2200),
        publishAt: editPublishAt,
      });
      setEditingId(null);
      onNotify('Scheduled post updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update post.', 'err');
    }
  }

  async function handleDelete(postId: string) {
    try {
      await deleteDocInOrg(org.id, 'scheduledPosts', postId);
      onNotify('Scheduled post removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete post.', 'err');
    }
  }

  async function handleDuplicatePost(post: ScheduledPost) {
    try {
      await createDocInOrg(
        org.id,
        'scheduledPosts',
        'post',
        {
          socialAccountId: post.socialAccountId,
          platform: post.platform,
          accountName: post.accountName,
          content: post.content,
          publishAt: post.publishAt,
          approvalStatus: 'draft',
          tiktokPrivacy: post.tiktokPrivacy,
          watermarkFreeConfirmed: post.watermarkFreeConfirmed,
          externalPostId: '',
          createdBy: uid,
        },
        ['createdAt', 'updatedAt'],
      );
      onNotify('Post duplicated as draft.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to duplicate post.', 'err');
    }
  }

  async function handleStatusTransition(postId: string, approvalStatus: ApprovalStatus, label: string) {
    try {
      await updateDocInOrg(org.id, 'scheduledPosts', postId, { approvalStatus });
      onNotify(label);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Status update failed.', 'err');
    }
  }

  // Build simple calendar buckets grouped by YYYY-MM-DD
  const postsByDate = filteredPosts.reduce<Record<string, ScheduledPost[]>>((acc, p) => {
    const key = (p.publishAt || '').slice(0, 10) || 'Unscheduled';
    if (!acc[key]) acc[key] = [];
    acc[key].push(p);
    return acc;
  }, {});
  const sortedDates = Object.keys(postsByDate).sort();

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            SMM Publisher · TikTok state:{' '}
            {org.tiktokAuditState === 'unaudited' ? 'Unaudited (SELF_ONLY locked)' : 'Audited'} · YouTube uploads:{' '}
            <span className="font-mono tabular-nums">{ytVideosUsed}/100</span>
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Content Calendar</h1>
        </div>
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => void handleCreatePost(e)}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900">Compose Scheduled Post</h2>
          <span className="text-xs text-slate-500">Queued for Client Portal approval</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Platform</span>
            <select
              value={platform}
              onChange={(e) => {
                setPlatform(e.target.value as Platform);
                setSelectedAccountId('');
              }}
              className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
            >
              <option value="instagram">Instagram Business</option>
              <option value="facebook">Facebook Page</option>
              <option value="youtube">YouTube Community / Video</option>
              <option value="tiktok">TikTok Direct Post</option>
              <option value="linkedin">LinkedIn</option>
              <option value="x">X (Twitter)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">
              {platformAccounts.length > 0 ? 'Connected Account' : 'Account Handle'}
            </span>
            {platformAccounts.length > 0 ? (
              <select
                value={activeAccount?.id || ''}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              >
                {platformAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.displayName} ({acc.status})
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                placeholder={`@${platform}.studio`}
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            )}
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Publish Time</span>
            <input
              type="datetime-local"
              value={publishAt}
              onChange={(e) => setPublishAt(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
            />
          </label>
        </div>

        <label className="block">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Caption / Post Copy</span>
            <span className="text-[11px] font-mono tabular-nums text-slate-400">{content.length} / 2200</span>
          </div>
          <textarea
            rows={3}
            maxLength={2200}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write compliant campaign copy..."
            className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
          />
        </label>

        {platform === 'tiktok' && (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-md grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">
                TikTok Privacy Level (
                {org.tiktokAuditState === 'unaudited' ? 'Locked to SELF_ONLY before audit — INV-4' : 'Audited'})
              </span>
              <select
                value={org.tiktokAuditState === 'unaudited' ? 'SELF_ONLY' : tiktokPrivacy}
                onChange={(e) =>
                  setTiktokPrivacy(e.target.value as 'SELF_ONLY' | 'PUBLIC_TO_EVERYONE' | 'MUTUAL_FOLLOW_FRIENDS')
                }
                disabled={org.tiktokAuditState === 'unaudited'}
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md disabled:bg-slate-100"
              >
                <option value="SELF_ONLY">SELF_ONLY (Private — 5-user / 24h cap)</option>
                <option value="MUTUAL_FOLLOW_FRIENDS">MUTUAL_FOLLOW_FRIENDS</option>
                <option value="PUBLIC_TO_EVERYONE">PUBLIC_TO_EVERYONE</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer pt-4 md:pt-5">
              <input
                type="checkbox"
                checked={hasWatermark}
                onChange={(e) => setHasWatermark(e.target.checked)}
                className="rounded border-slate-300 text-red-600 focus:ring-red-500"
              />
              <span>Simulate app-injected watermark / overlay (tests INV-3 block)</span>
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void createPostWithStatus('draft')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            Save Draft
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <CalendarDays className="w-4 h-4" />
            {saving ? 'Scheduling...' : 'Schedule Post'}
          </button>
        </div>
      </form>

      {/* Filter Bar + Queue / Grid Switch */}
      <section className="bg-white border border-slate-200 rounded-lg">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900">Scheduled Queue ({filteredPosts.length})</h2>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md text-xs">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`px-2.5 py-1 rounded font-medium ${
                  viewMode === 'list' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                List
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`px-2.5 py-1 rounded font-medium ${
                  viewMode === 'grid' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Calendar
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(['all', 'draft', 'pending_client', 'approved', 'rejected', 'published', 'failed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                  filter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st === 'all' ? 'All' : st.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        {filteredPosts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No scheduled posts in this filter. Compose one above to test client approval and audited publishing.
          </div>
        ) : viewMode === 'grid' ? (
          <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sortedDates.map((dateKey) => (
              <div key={dateKey} className="border border-slate-200 rounded-lg p-4 bg-slate-50/50 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <span className="text-xs font-mono font-semibold text-slate-900">{dateKey}</span>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {postsByDate[dateKey].length} post{postsByDate[dateKey].length === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="space-y-2.5">
                  {postsByDate[dateKey].map((post) => (
                    <div key={post.id} className="bg-white border border-slate-200 rounded-md p-3 space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium capitalize text-slate-700">{post.platform}</span>
                        <span
                          className={`font-semibold uppercase ${
                            post.approvalStatus === 'published' || post.approvalStatus === 'approved'
                              ? 'text-emerald-700'
                              : post.approvalStatus === 'failed' || post.approvalStatus === 'rejected'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {post.approvalStatus.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-800 line-clamp-3">{post.content}</p>
                      <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 gap-2">
                        <span className="text-[11px] font-mono text-slate-400">
                          {(post.publishAt || '').slice(11, 16) || '—'}
                        </span>
                        <div className="flex items-center gap-1">
                          {(post.approvalStatus === 'draft' || post.approvalStatus === 'rejected') && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleStatusTransition(
                                  post.id,
                                  'pending_client',
                                  'Submitted to Client Portal for review.',
                                )
                              }
                              className="px-2 py-1 text-[10px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap"
                            >
                              Send
                            </button>
                          )}
                          {post.approvalStatus !== 'published' && (
                            <button
                              type="button"
                              disabled={publishingId === post.id}
                              onClick={() => void handlePublishPost(post)}
                              className="px-2 py-1 text-[10px] font-medium bg-[#1D4ED8] text-white rounded hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
                            >
                              {publishingId === post.id ? '...' : 'Publish'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDuplicatePost(post)}
                            className="p-1 text-slate-400 hover:text-[#1D4ED8] rounded hover:bg-slate-100"
                            aria-label="Duplicate post as draft"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(post.id)}
                            className="p-1 text-slate-400 hover:text-red-700 rounded hover:bg-slate-100"
                            aria-label="Delete scheduled post"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredPosts.map((post) => {
              const isEditing = editingId === post.id;
              return (
                <div key={post.id} className="p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-medium text-slate-800 capitalize">{post.platform}</span>
                      <span aria-hidden="true">·</span>
                      <span>{post.accountName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{post.publishAt}</span>
                      {post.tiktokPrivacy !== 'NONE' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{post.tiktokPrivacy}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold uppercase ${
                          post.approvalStatus === 'published' || post.approvalStatus === 'approved'
                            ? 'text-emerald-700'
                            : post.approvalStatus === 'failed' || post.approvalStatus === 'rejected'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {post.approvalStatus.replace('_', ' ')}
                      </span>
                    </div>

                    {isEditing ? (
                      <div className="mt-3 space-y-2.5 max-w-2xl">
                        <textarea
                          rows={2}
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="datetime-local"
                            value={editPublishAt}
                            onChange={(e) => setEditPublishAt(e.target.value)}
                            className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                          />
                          <button
                            type="button"
                            onClick={() => void saveEdit(post.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#1D4ED8] text-white rounded-md"
                          >
                            <Check className="w-3.5 h-3.5" /> Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md"
                          >
                            <X className="w-3.5 h-3.5" /> Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="mt-1.5 text-sm text-slate-800">{post.content}</p>
                        {post.externalPostId && (
                          <p className="mt-1 text-xs font-mono text-slate-500">
                            externalPostId: {post.externalPostId}
                          </p>
                        )}
                      </>
                    )}
                  </div>

                  {!isEditing && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(post.approvalStatus === 'draft' || post.approvalStatus === 'rejected') && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleStatusTransition(post.id, 'pending_client', 'Submitted to Client Portal for review.')
                          }
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
                        >
                          Send to Portal
                        </button>
                      )}
                      {post.approvalStatus !== 'published' && (
                        <>
                          <button
                            type="button"
                            onClick={() => startEdit(post)}
                            className="p-1.5 text-slate-400 hover:text-slate-800 rounded-md hover:bg-slate-100 transition-colors"
                            aria-label="Edit scheduled post"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePublishPost(post)}
                            disabled={publishingId === post.id}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0"
                          >
                            <Send className="w-3.5 h-3.5" />
                            {publishingId === post.id ? 'Publishing...' : 'Publish'}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDuplicatePost(post)}
                        className="p-1.5 text-slate-400 hover:text-[#1D4ED8] rounded-md hover:bg-slate-100 transition-colors"
                        aria-label="Duplicate post as draft"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(post.id)}
                        className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-slate-100 transition-colors"
                        aria-label="Delete scheduled post"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
