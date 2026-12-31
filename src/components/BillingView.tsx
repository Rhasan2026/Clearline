import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { BILLING_ADDONS, BILLING_PLANS } from '../data/billingCatalog';
import type { Organization, SocialAccount, SubscriptionTier } from '../lib/types';
import { updateOrgSettings } from '../lib/workspaceData';

interface Props {
  org: Organization;
  accounts: SocialAccount[];
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function BillingView({ org, accounts, onNotify }: Props) {
  const [scanResult, setScanResult] = useState<{
    compliant: boolean;
    violations: Array<{ itemName: string; term: string }>;
  } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [customName, setCustomName] = useState('Engagement Package — 10k Likes');

  async function handleSelectTier(tier: SubscriptionTier, accountLimit: number, seatLimit: number) {
    try {
      await updateOrgSettings(org.id, { subscriptionTier: tier, accountLimit, seatLimit });
      onNotify(`Switched organization entitlement to ${tier.toUpperCase()} (${accountLimit} accounts / ${seatLimit} seats).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to switch plan.', 'err');
    }
  }

  async function handleScanCatalog(includeTestItem: boolean) {
    setScanning(true);
    try {
      const items = [
        ...BILLING_PLANS.map((p) => ({ name: p.name, description: p.description })),
        ...BILLING_ADDONS.map((a) => ({ name: a.name, description: a.description })),
        ...(includeTestItem ? [{ name: customName, description: 'Synthetic metadata scan check' }] : []),
      ];
      const res = await fetch('/api/billing/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const data = (await res.json()) as {
        compliant: boolean;
        violations: Array<{ itemName: string; term: string }>;
        error?: string;
      };
      if (!res.ok) {
        onNotify(data.error || 'Billing metadata scan failed.', 'err');
        return;
      }
      setScanResult(data);
    } catch {
      onNotify('Could not reach billing scanner service.', 'err');
    } finally {
      setScanning(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-medium text-slate-500">
          INV-0.3 Seat & Workspace Billing · Active: {org.subscriptionTier.toUpperCase()} ({accounts.length} / {org.accountLimit} accounts used)
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Billing & Entitlements
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {BILLING_PLANS.map((plan) => {
          const active = org.subscriptionTier === plan.id;
          return (
            <div
              key={plan.id}
              className={`bg-white border rounded-lg p-6 flex flex-col justify-between ${
                active ? 'border-[#1D4ED8]' : 'border-slate-200'
              }`}
            >
              <div>
                <p className="text-xs font-medium text-slate-500">{plan.audience}</p>
                <h2 className="mt-1 text-base font-semibold text-slate-900">{plan.name}</h2>
                <p className="mt-3 text-2xl font-semibold font-mono tabular-nums text-slate-900">
                  {plan.priceMonthly}
                  {plan.priceMonthly !== 'Custom' && (
                    <span className="text-xs font-sans font-normal text-slate-500"> / month</span>
                  )}
                </p>
                <p className="mt-2 text-xs text-slate-600">{plan.description}</p>
                <ul className="mt-4 space-y-1.5 text-xs text-slate-700 border-t border-slate-200 pt-4">
                  {plan.features.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={() => void handleSelectTier(plan.id, plan.accountLimit, plan.seatLimit)}
                className={`mt-6 w-full py-2 text-xs font-medium rounded-md transition-colors ${
                  active
                    ? 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#1D4ED8]/20'
                    : 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                }`}
              >
                {active ? 'Active Plan' : `Switch to ${plan.id}`}
              </button>
            </div>
          );
        })}
      </div>

      {/* Add-ons */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        {BILLING_ADDONS.map((addon) => (
          <div key={addon.name} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium text-slate-900">{addon.name}</p>
              <p className="text-xs text-slate-600">{addon.description}</p>
            </div>
            <span className="text-sm font-mono tabular-nums text-slate-800 whitespace-nowrap">{addon.price}</span>
          </div>
        ))}
      </section>

      {/* INV-0.3 Metadata Compliance Scanner */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Stripe Metadata Scanner (INV-0.3)</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Verifies forbidden terms (votes, likes, followers, views, engagement package) never enter product metadata.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleScanCatalog(false)}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {scanning ? 'Scanning...' : 'Scan Live Catalog'}
            </button>
            <button
              type="button"
              onClick={() => void handleScanCatalog(true)}
              disabled={scanning}
              className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-60 whitespace-nowrap"
            >
              Test Prohibited Item
            </button>
          </div>
        </div>

        <input
          type="text"
          value={customName}
          onChange={(e) => setCustomName(e.target.value)}
          className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
        />

        {scanResult && (
          <div
            className={`p-3 rounded-md border text-xs ${
              scanResult.compliant
                ? 'bg-emerald-50/50 border-emerald-200 text-emerald-900'
                : 'bg-red-50/50 border-red-200 text-red-900'
            }`}
          >
            {scanResult.compliant
              ? 'PASS — Zero forbidden engagement terms detected in billing metadata.'
              : `BLOCKED (INV-0.3) — Violations: ${scanResult.violations.map((v) => `"${v.term}" in ${v.itemName}`).join('; ')}`}
          </div>
        )}
      </section>
    </div>
  );
}
