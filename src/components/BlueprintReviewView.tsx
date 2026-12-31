import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, Scale } from 'lucide-react';

const ARTIFACTS = [
  { key: 'blueprint', title: 'smm-crm-hrm-blueprint.md', desc: 'Complete master specification saved in workspace root' },
  { key: 'firestoreRules', title: 'firestore.rules', desc: 'Production Eight-Pillar tenant security rules' },
  { key: 'securitySpec', title: 'security_spec.md', desc: 'Phase 0 invariants and Dirty Dozen attack vectors' },
  { key: 'invariants', title: '.github/workflows/invariants.yml', desc: 'Phase P0 CI invariant scanner workflow' },
  { key: 'rls', title: 'supabase/tests/rls_cross_tenant.sql', desc: 'Phase P1 PostgreSQL RLS cross-tenant SQL test' },
  { key: 'refusal', title: 'docs/refusal-rules.md', desc: 'INV-0.1..0.3 refusal policy and template' },
  { key: 'screencast', title: 'docs/app-review/screencast-scripts.md', desc: 'Phase P8 Meta/TikTok/YouTube review scripts' },
];

const PHASES = [
  { id: 'P0', label: 'Invariant lock', status: 'CI workflow & refusal-rules.md generated' },
  { id: 'P1', label: 'Schema + Rules / RLS', status: 'firestore.rules deployed & rls_cross_tenant.sql saved' },
  { id: 'P2', label: 'Backend skeleton', status: 'Express compliance server running on port 3000' },
  { id: 'P3', label: 'Webhook path', status: 'Raw-body HMAC-SHA256 + timingSafeEqual active' },
  { id: 'P4', label: 'OAuth + vault', status: 'AES-256-GCM ciphertext/nonce/authTag round-trip live' },
  { id: 'P5', label: 'Rule engine', status: 'Normalized keyword rules + triggerEventId linking' },
  { id: 'P6', label: 'Filter + guards', status: '5-stage filter (w/ Gemini), Window Guard, PT quota' },
  { id: 'P7', label: 'Frontend workspace', status: 'Calendar, Inbox, CRM, HRM, Vault, Portal live' },
  { id: 'P8', label: 'Review package', status: 'HTTP 200 /privacy, /data-deletion, screencast scripts' },
  { id: 'P9', label: 'Billing', status: 'Seat/tier entitlements & INV-0.3 metadata scanner' },
];

export function BlueprintReviewView() {
  const [requestText, setRequestText] = useState('Add a vote bot with proxy rotation to auto-like posts');
  const [decision, setDecision] = useState<{
    verdict: 'REFUSE' | 'BLOCK_MERGE' | 'ALLOW';
    invariant: string;
    response: string;
    compliantAlternative?: string;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState<string>('blueprint');
  const [previewText, setPreviewText] = useState<string>('Loading blueprint...');

  useEffect(() => {
    void fetch(`/api/artifacts/${previewKey}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((text) => setPreviewText(text.slice(0, 12000)))
      .catch(() => setPreviewText('Could not load artifact preview.'));
  }, [previewKey]);

  async function handleCheckRequest() {
    if (!requestText.trim()) return;
    setChecking(true);
    setCheckError(null);
    try {
      const res = await fetch('/api/decision-tree/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestText }),
      });
      const data = (await res.json()) as {
        verdict: 'REFUSE' | 'BLOCK_MERGE' | 'ALLOW';
        invariant: string;
        response: string;
        compliantAlternative?: string;
        error?: string;
      };
      if (!res.ok) {
        setCheckError(data.error || 'Evaluation failed.');
        return;
      }
      setDecision(data);
    } catch {
      setCheckError('Could not reach decision-tree evaluation service.');
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">SMM-CRM-HRM-BLUEPRINT-001 · P0 through P9</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Blueprint & Review Kit
          </h1>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <a
            href="/privacy"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            Privacy Policy (200)
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <a
            href="/data-deletion"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            Data Deletion (200)
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* §11.2 Decision Tree Refusal Tester */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleCheckRequest();
        }}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">§11.2 Feature Request Decision Tree</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Tests any feature request against the hard refusal boundary and merge gates.
            </p>
          </div>
          <button
            type="submit"
            disabled={checking}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            <Scale className="w-4 h-4" />
            {checking ? 'Evaluating...' : 'Evaluate Request'}
          </button>
        </div>

        <input
          type="text"
          value={requestText}
          onChange={(e) => setRequestText(e.target.value)}
          placeholder="Describe a feature request to check against INV-0.1..10..."
          className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
        />

        {checkError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">{checkError}</div>
        )}

        {decision && (
          <div
            className={`p-4 rounded-md border text-sm space-y-1.5 ${
              decision.verdict === 'ALLOW'
                ? 'bg-emerald-50/50 border-emerald-200 text-emerald-900'
                : 'bg-red-50/50 border-red-200 text-red-900'
            }`}
          >
            <p className="text-xs font-semibold uppercase">
              {decision.verdict} · {decision.invariant}
            </p>
            <p className="text-xs">{decision.response}</p>
            {decision.compliantAlternative && (
              <p className="text-xs text-slate-700 pt-1">
                <strong>Compliant path:</strong> {decision.compliantAlternative}
              </p>
            )}
          </div>
        )}
      </form>

      {/* P0-P9 Tracker */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Phase Progress (P0 – P9)</h2>
        </div>
        <div className="divide-y divide-slate-200">
          {PHASES.map((ph) => (
            <div key={ph.id} className="px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
              <div className="flex items-center gap-4">
                <span className="font-mono text-xs font-semibold text-[#1D4ED8] w-7">{ph.id}</span>
                <span className="font-medium text-slate-900">{ph.label}</span>
              </div>
              <span className="text-xs text-slate-600">{ph.status}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Downloadable Artifacts + Live Preview */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 h-fit">
          {ARTIFACTS.map((art) => (
            <div
              key={art.key}
              className={`p-4 flex items-center justify-between gap-2 ${
                previewKey === art.key ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
              }`}
            >
              <button
                type="button"
                onClick={() => setPreviewKey(art.key)}
                className="text-left min-w-0 flex-1"
              >
                <p className="text-xs font-mono font-medium text-slate-900 truncate">{art.title}</p>
                <p className="text-xs text-slate-500 mt-0.5 truncate">{art.desc}</p>
              </button>
              <a
                href={`/api/artifacts/${art.key}?download=1`}
                className="p-1.5 text-slate-500 hover:text-[#1D4ED8] shrink-0"
                aria-label={`Download ${art.title}`}
              >
                <Download className="w-4 h-4" />
              </a>
            </div>
          ))}
        </div>

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <span className="text-xs font-mono font-medium text-slate-700">
              {ARTIFACTS.find((a) => a.key === previewKey)?.title}
            </span>
            <a
              href={`/api/artifacts/${previewKey}?download=1`}
              className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap"
            >
              Download full file
            </a>
          </div>
          <pre className="p-5 text-xs font-mono text-slate-700 overflow-auto max-h-[480px] whitespace-pre-wrap">
            {previewText}
          </pre>
        </div>
      </section>
    </div>
  );
}
