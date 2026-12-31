import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import type { NavSection, Organization, ScheduledPost } from '../lib/types';
import { updateDocInOrg } from '../lib/workspaceData';

interface Props {
  org: Organization;
  posts: ScheduledPost[];
  onNavigate?: (section: NavSection) => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function ClientPortalView({ org, posts, onNavigate, onNotify }: Props) {
  const [tab, setTab] = useState<'pending' | 'reviewed' | 'published'>('pending');

  const pending = posts.filter((p) => p.approvalStatus === 'pending_client');
  const reviewed = posts.filter((p) => p.approvalStatus === 'approved' || p.approvalStatus === 'rejected');
  const published = posts.filter((p) => p.approvalStatus === 'published');

  async function handleReview(postId: string, status: 'approved' | 'rejected') {
    try {
      await updateDocInOrg(org.id, 'scheduledPosts', postId, { approvalStatus: status });
      onNotify(status === 'approved' ? 'Post approved for publishing.' : 'Requested changes on post.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update approval.', 'err');
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 tabular-nums">
            Client approval surface · {pending.length} pending review · {published.length} published
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Client Approval Portal</h1>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md w-fit">
          <button
            type="button"
            onClick={() => setTab('pending')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
              tab === 'pending' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Pending ({pending.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('reviewed')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
              tab === 'reviewed' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Reviewed ({reviewed.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('published')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
              tab === 'published' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Published ({published.length})
          </button>
        </div>
      </div>

      {tab === 'pending' && (
        <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          {pending.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 space-y-3">
              <p>
                All scheduled posts have been reviewed. Schedule a post in Content Calendar to send it here for client sign-off.
              </p>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('calendar')}
                  className="inline-flex items-center px-3.5 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] whitespace-nowrap"
                >
                  Schedule a post
                </button>
              )}
            </div>
          ) : (
            pending.map((post) => (
              <div key={post.id} className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-500">
                    <span className="font-medium text-slate-800 capitalize">{post.platform}</span> · {post.accountName} ·{' '}
                    <span className="font-mono tabular-nums">{post.publishAt}</span>
                    {post.tiktokPrivacy !== 'NONE' && (
                      <>
                        {' '}
                        · <span className="font-mono">{post.tiktokPrivacy}</span>
                      </>
                    )}
                  </p>
                  <p className="mt-2 text-sm text-slate-900">{post.content}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleReview(post.id, 'approved')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-700 text-white rounded-md hover:bg-emerald-800 whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReview(post.id, 'rejected')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    Request Changes
                  </button>
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {tab === 'reviewed' && (
        <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          {reviewed.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No reviewed posts yet.</div>
          ) : (
            reviewed.map((p) => (
              <div key={p.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-500">
                    <span className="capitalize font-medium text-slate-700">{p.platform}</span> · {p.accountName} ·{' '}
                    <span className="font-mono">{p.publishAt}</span>
                  </p>
                  <p className="text-slate-800 mt-1 truncate">{p.content}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span
                    className={`text-xs font-semibold uppercase whitespace-nowrap ${
                      p.approvalStatus === 'approved' ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {p.approvalStatus}
                  </span>
                  {p.approvalStatus === 'rejected' ? (
                    <button
                      type="button"
                      onClick={() => void handleReview(p.id, 'approved')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-white border border-emerald-200 rounded-md hover:bg-emerald-50 whitespace-nowrap"
                    >
                      <Check className="w-3 h-3" />
                      Approve
                    </button>
                  ) : (
                    <>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('calendar')}
                          className="inline-flex items-center px-2.5 py-1 text-xs font-medium text-[#1D4ED8] bg-white border border-[#1D4ED8]/30 rounded-md hover:bg-blue-50 whitespace-nowrap"
                        >
                          Open in Calendar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleReview(p.id, 'rejected')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 whitespace-nowrap"
                      >
                        <X className="w-3 h-3" />
                        Request Changes
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {tab === 'published' && (
        <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          {published.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No published posts yet.</div>
          ) : (
            published.map((p) => (
              <div key={p.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">
                    <span className="capitalize font-medium text-slate-700">{p.platform}</span> · {p.accountName} ·{' '}
                    <span className="font-mono">{p.publishAt}</span>
                  </p>
                  <p className="text-slate-800 mt-1">{p.content}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs font-mono text-emerald-700 whitespace-nowrap">
                    {p.externalPostId || 'published'}
                  </span>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('calendar')}
                      className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap"
                    >
                      Open in Calendar
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </section>
      )}
    </div>
  );
}
