import React from 'react';
import { Download } from 'lucide-react';
import type {
  AutomationRule,
  ComplianceIncident,
  CrmContact,
  CrmDeal,
  HrmAttendance,
  HrmEmployee,
  HrmTask,
  Organization,
  OutboundAction,
  Platform,
  ScheduledPost,
  SocialAccount,
  WebhookLog,
} from '../lib/types';
import { getTodayPtClient } from '../lib/workspaceData';
import { buildCsv } from '../lib/csv';

interface Props {
  org: Organization;
  accounts: SocialAccount[];
  posts: ScheduledPost[];
  rules: AutomationRule[];
  webhookLogs: WebhookLog[];
  outboundActions: OutboundAction[];
  contacts: CrmContact[];
  deals: CrmDeal[];
  employees: HrmEmployee[];
  attendance: HrmAttendance[];
  tasks: HrmTask[];
  incidents: ComplianceIncident[];
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

const PLATFORMS: Platform[] = ['instagram', 'facebook', 'youtube', 'tiktok', 'linkedin', 'x'];

export function AnalyticsView({
  org,
  accounts,
  posts,
  rules,
  webhookLogs,
  outboundActions,
  contacts,
  deals,
  employees,
  attendance,
  tasks,
  incidents,
  onNotify,
}: Props) {
  const validWebhooks = webhookLogs.filter((w) => w.signatureValid).length;
  const rejectedWebhooks = webhookLogs.length - validWebhooks;

  const triggeredContacts = contacts.filter((c) => c.triggerEventId.length > 0).length;
  const activePipelineCents = deals
    .filter((d) => d.stage !== 'lost')
    .reduce((sum, d) => sum + d.valueCents, 0);
  const wonRevenueCents = deals
    .filter((d) => d.stage === 'won')
    .reduce((sum, d) => sum + d.valueCents, 0);
  const closedCount = deals.filter((d) => d.stage === 'won' || d.stage === 'lost').length;
  const winRate = closedCount > 0 ? Math.round((deals.filter((d) => d.stage === 'won').length / closedCount) * 100) : 0;

  const approvedActions = outboundActions.filter((a) => a.filterStatus === 'approved').length;
  const quarantinedActions = outboundActions.filter((a) => a.filterStatus === 'quarantined').length;
  const rejectedActions = outboundActions.filter((a) => a.filterStatus === 'rejected').length;
  const sentActions = outboundActions.filter((a) => a.dispatchStatus === 'sent').length;

  const totalHours = attendance.reduce((sum, a) => sum + Math.max(0, (a.clockOutMs - a.clockInMs) / 3600000), 0);
  const payrollCents = employees.reduce((sum, emp) => {
    const empHours = attendance
      .filter((a) => a.employeeId === emp.id)
      .reduce((acc, a) => acc + Math.max(0, (a.clockOutMs - a.clockInMs) / 3600000), 0);
    return sum + empHours * emp.hourlyRateCents;
  }, 0);
  const netMarginCents = wonRevenueCents - payrollCents;
  const tasksDone = tasks.filter((t) => t.status === 'done').length;

  const platformRows = PLATFORMS.map((p) => {
    const pAccounts = accounts.filter((a) => a.platform === p).length;
    const pPosts = posts.filter((post) => post.platform === p).length;
    const pPublished = posts.filter((post) => post.platform === p && post.approvalStatus === 'published').length;
    const pRules = rules.filter((r) => r.platform === p && r.enabled).length;
    const pActions = outboundActions.filter((a) => a.platform === p).length;
    return { platform: p, accounts: pAccounts, posts: pPosts, published: pPublished, rules: pRules, actions: pActions };
  });

  const maxActivity = Math.max(1, ...platformRows.map((r) => r.posts + r.actions));

  function handleExportExecutiveCsv() {
    const csv = buildCsv([
      ['Metric', 'Value'],
      ['Organization', org.name],
      ['Report Date (PT)', getTodayPtClient()],
      ['Connected Social Accounts', accounts.length],
      ['Scheduled Posts Total', posts.length],
      ['Published Posts', posts.filter((p) => p.approvalStatus === 'published').length],
      ['Enabled Automation Rules', rules.filter((r) => r.enabled).length],
      ['Verified Webhooks (200)', validWebhooks],
      ['Rejected Webhooks (401)', rejectedWebhooks],
      ['Outbound Actions Sent', sentActions],
      ['Outbound Actions Quarantined', quarantinedActions],
      ['Outbound Actions Rejected', rejectedActions],
      ['CRM Contacts Total', contacts.length],
      ['CRM Triggered Contacts (INV-1)', triggeredContacts],
      ['Active Pipeline (USD)', (activePipelineCents / 100).toFixed(2)],
      ['Won Revenue (USD)', (wonRevenueCents / 100).toFixed(2)],
      ['Deal Win Rate (%)', winRate],
      ['HRM Staff Count', employees.length],
      ['Total Hours Logged', totalHours.toFixed(2)],
      ['Estimated Payroll (USD)', (payrollCents / 100).toFixed(2)],
      ['Tasks Completed', `${tasksDone} / ${tasks.length}`],
      ['Open Compliance Incidents', incidents.filter((i) => !i.acknowledged).length],
    ]);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `clearline-executive-report-${getTodayPtClient()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    onNotify('Executive analytics report exported as CSV.');
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Live cross-module aggregation · SMM · Automation · CRM · HRM ({getTodayPtClient()})
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Analytics & Reports
          </h1>
        </div>
        <button
          type="button"
          onClick={handleExportExecutiveCsv}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          Export Report CSV
        </button>
      </div>

      {/* Top Executive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Won CRM revenue</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            ${(wonRevenueCents / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Win rate: {winRate}% ({closedCount} closed)
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">HRM payroll cost</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            ${(payrollCents / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {totalHours.toFixed(1)} hrs logged · {employees.length} staff
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Agency net margin</p>
          <p
            className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
              netMarginCents >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            ${(netMarginCents / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </p>
          <p className="mt-1 text-xs text-slate-500">Won deals minus logged labor</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Task completion</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {tasks.length > 0 ? `${Math.round((tasksDone / tasks.length) * 100)}%` : '0%'}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {tasksDone} / {tasks.length} tasks done
          </p>
        </div>
      </div>

      {/* SMM -> CRM Funnel & Content Filter Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">SMM to CRM Conversion Funnel</h2>
            <p className="text-xs text-slate-500 mt-0.5">Measured strictly from persisted workspace records.</p>
          </div>
          <div className="space-y-4">
            {[
              { label: 'Verified incoming webhooks (200)', value: validWebhooks, max: Math.max(1, validWebhooks, contacts.length) },
              { label: 'Traceable CRM leads (INV-1)', value: triggeredContacts, max: Math.max(1, validWebhooks, contacts.length) },
              { label: 'Active CRM pipeline deals', value: deals.length, max: Math.max(1, validWebhooks, contacts.length, deals.length) },
              { label: 'Won client retainers', value: deals.filter((d) => d.stage === 'won').length, max: Math.max(1, deals.length) },
            ].map((step) => {
              const pct = Math.min(100, Math.round((step.value / step.max) * 100));
              return (
                <div key={step.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{step.label}</span>
                    <span className="font-mono tabular-nums text-slate-900 font-semibold">{step.value}</span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-[#1D4ED8] transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Outbound Moderation Verdicts (INV-9)</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {outboundActions.length} audited actions · {incidents.filter((i) => !i.acknowledged).length} open incidents
            </p>
          </div>
          <div className="space-y-4">
            {[
              { label: 'Approved', value: approvedActions, color: 'bg-emerald-600' },
              { label: 'Human quarantine', value: quarantinedActions, color: 'bg-amber-500' },
              { label: 'Rejected / Red-line blocked', value: rejectedActions, color: 'bg-red-600' },
              { label: 'Dispatched (sent)', value: sentActions, color: 'bg-[#1D4ED8]' },
            ].map((item) => {
              const pct =
                outboundActions.length > 0
                  ? Math.min(100, Math.round((item.value / outboundActions.length) * 100))
                  : 0;
              return (
                <div key={item.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{item.label}</span>
                    <span className="font-mono tabular-nums text-slate-900 font-semibold">
                      {item.value} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className={`h-full ${item.color} transition-all`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Platform Breakdown Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Channel Activity Matrix</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-6">Platform</th>
                <th className="py-2.5 px-4 text-right">Accounts</th>
                <th className="py-2.5 px-4 text-right">Enabled Rules</th>
                <th className="py-2.5 px-4 text-right">Posts (Pub)</th>
                <th className="py-2.5 px-4 text-right">Outbound Actions</th>
                <th className="py-2.5 px-6 w-48">Volume</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {platformRows.map((row) => {
                const volPct = Math.round(((row.posts + row.actions) / maxActivity) * 100);
                return (
                  <tr key={row.platform} className="hover:bg-slate-50/70">
                    <td className="py-3 px-6 font-medium text-slate-900 capitalize">{row.platform}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">{row.accounts}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">{row.rules}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {row.posts} ({row.published})
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">{row.actions}</td>
                    <td className="py-3 px-6">
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-[#1D4ED8]" style={{ width: `${volPct}%` }} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
