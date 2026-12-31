import React, { useState } from 'react';
import { ArrowRight, Check, Scale, ShieldCheck, Layers, Menu, X } from 'lucide-react';
import { BILLING_ADDONS, BILLING_PLANS } from '../data/billingCatalog';

const HERO_IMG = '/src/assets/images/hero_clearline_workspace_1798619166480.jpg';
const SMM_IMG = '/src/assets/images/feature_smm_studio_1798619165812.jpg';
const VAULT_IMG = '/src/assets/images/feature_compliance_vault_1798619164587.jpg';
const PORTRAIT_IMG = '/src/assets/images/avatar_lead_portrait_1798619166964.jpg';

const SEVEN_STEPS = [
  { num: '01', title: 'Signed webhook verification', desc: 'Raw request body validated with constant-time HMAC-SHA256 before JSON parsing.' },
  { num: '02', title: 'Normalized keyword match', desc: 'Unicode NFKC, zero-width stripping, and leetspeak folding match rules deterministically.' },
  { num: '03', title: 'Traceable CRM contact', desc: 'Every reactive lead writes a non-null triggerEventId referencing the user event.' },
  { num: '04', title: 'Five-stage content filter', desc: 'Red-line blocker, local scoring, optional Gemini review (>=85%), and human quarantine.' },
  { num: '05', title: 'Meta Window Guard', desc: 'Enforces the 24h DM window and single 7-day, non-cross-Page Private Reply rule.' },
  { num: '06', title: 'YouTube PT-day budgeter', desc: '50 units per comment reply against 10,000/day, with separate 100/day buckets.' },
  { num: '07', title: 'Audited outbound dispatch', desc: 'Every call logs through outbound_actions and records the resulting external ID.' },
];

interface Props {
  onSignIn: () => void;
  onOpenAuth?: (mode: 'signin' | 'signup') => void;
  signingIn: boolean;
  authError: string | null;
  onReturnToWorkspace?: () => void;
}

function ImageWithFallback({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-500 p-6 ${className || ''}`}
      >
        <Layers className="w-8 h-8 mb-2 text-[#1D4ED8]/70" />
        <span className="text-xs font-medium text-center">{alt}</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function LandingPage({ onSignIn, onOpenAuth, signingIn, authError, onReturnToWorkspace }: Props) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [probeInput, setProbeInput] = useState('Add an auto-like vote bot with proxy rotation');
  const [probeLoading, setProbeLoading] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probeResult, setProbeResult] = useState<{
    verdict: 'REFUSE' | 'BLOCK_MERGE' | 'ALLOW';
    invariant: string;
    response: string;
    compliantAlternative?: string;
  } | null>(null);

  const [leadEmail, setLeadEmail] = useState('');
  const [leadAgency, setLeadAgency] = useState('');
  const [leadTeamSize, setLeadTeamSize] = useState('5–15 seats');
  const [leadError, setLeadError] = useState<string | null>(null);
  const [leadSubmitting, setLeadSubmitting] = useState(false);
  const [leadRefId, setLeadRefId] = useState<string | null>(null);
  const [leadSubmitted, setLeadSubmitted] = useState(false);

  async function handleRunProbe(e: React.FormEvent) {
    e.preventDefault();
    if (!probeInput.trim()) return;
    setProbeLoading(true);
    setProbeError(null);
    try {
      const res = await fetch('/api/decision-tree/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestText: probeInput }),
      });
      if (!res.ok) {
        setProbeResult(null);
        setProbeError(`Could not evaluate request (HTTP ${res.status}).`);
        return;
      }
      const data = (await res.json()) as {
        verdict: 'REFUSE' | 'BLOCK_MERGE' | 'ALLOW';
        invariant: string;
        response: string;
        compliantAlternative?: string;
      };
      setProbeResult(data);
    } catch {
      setProbeResult(null);
      setProbeError('Could not reach compliance decision-tree service.');
    } finally {
      setProbeLoading(false);
    }
  }

  async function handleLeadSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLeadError(null);
    const trimmedEmail = leadEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setLeadError('Please enter a valid work email address.');
      return;
    }
    if (leadAgency.trim().length < 2) {
      setLeadError('Please enter your agency or team name.');
      return;
    }
    setLeadSubmitting(true);
    try {
      const res = await fetch('/api/leads/demo-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: trimmedEmail,
          agency: leadAgency.trim(),
          teamSize: leadTeamSize,
        }),
      });
      const data = (await res.json()) as { accepted?: boolean; referenceId?: string; error?: string };
      if (!res.ok || !data.accepted) {
        setLeadError(data.error || 'Could not record your request. Please try again.');
        return;
      }
      setLeadRefId(data.referenceId || null);
      setLeadSubmitted(true);
    } catch {
      setLeadError('Unable to reach server. Please try again shortly.');
    } finally {
      setLeadSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 h-16 px-6 lg:px-10 bg-white/95 backdrop-blur-sm border-b border-slate-200 flex items-center justify-between gap-8">
        <a
          href="#top"
          className="inline-flex items-center gap-2.5 text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true" className="shrink-0">
            <rect x="2" y="2" width="16" height="16" rx="4" fill="#1D4ED8" />
            <path d="M6.2 10.2L8.9 12.9L13.8 7.5" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Clearline
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
          <a href="#capabilities" className="hover:text-slate-900 whitespace-nowrap shrink-0">
            Capabilities
          </a>
          <a href="#compliance" className="hover:text-slate-900 whitespace-nowrap shrink-0">
            Compliance
          </a>
          <a href="#pricing" className="hover:text-slate-900 whitespace-nowrap shrink-0">
            Pricing
          </a>
          <a href="#security" className="hover:text-slate-900 whitespace-nowrap shrink-0">
            Security
          </a>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {onReturnToWorkspace ? (
            <button
              type="button"
              onClick={onReturnToWorkspace}
              className="px-4 py-2 text-xs font-semibold bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] whitespace-nowrap shrink-0"
            >
              Open workspace
            </button>
          ) : onOpenAuth ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onOpenAuth('signin')}
                disabled={signingIn}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('signup')}
                disabled={signingIn}
                className="px-4 py-2 text-xs font-semibold bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                Sign up
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={signingIn}
              className="px-4 py-2 text-xs font-semibold bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {signingIn ? 'Signing in...' : 'Sign in with Google'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="md:hidden p-1.5 text-slate-600 hover:text-slate-900"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {mobileMenuOpen && (
        <nav className="md:hidden bg-white border-b border-slate-200 px-6 py-3 flex flex-col gap-2 text-sm font-medium text-slate-700 sticky top-16 z-20">
          <a href="#capabilities" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#1D4ED8]">
            Capabilities
          </a>
          <a href="#compliance" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#1D4ED8]">
            Compliance
          </a>
          <a href="#pricing" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#1D4ED8]">
            Pricing
          </a>
          <a href="#security" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-[#1D4ED8]">
            Security
          </a>
        </nav>
      )}

      <main id="top" className="flex-1">
        {/* Hero Split */}
        <section className="max-w-[1280px] mx-auto px-6 lg:px-10 pt-14 pb-16 lg:pt-20 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-slate-500">
                Multi-tenant SaaS · Official Instagram, Facebook, YouTube, TikTok, LinkedIn &amp; X APIs
              </p>
              <h1 className="mt-4 text-[clamp(2.25rem,4vw,3.5rem)] leading-[1.08] font-semibold tracking-tight text-slate-900 max-w-xl">
                Social operations, CRM, and staff HRM built to pass platform review
              </h1>
              <p className="mt-5 text-base leading-relaxed text-slate-600 max-w-[54ch]">
                Clearline gives digital agencies one workspace to schedule posts, reply inside Meta messaging windows, turn verified comments into CRM deals, and export payroll—with zero bot engagement, password storage, or hidden API bypasses.
              </p>

              {authError && (
                <div className="mt-5 p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md max-w-lg">
                  {authError}
                </div>
              )}

              <div className="mt-8 flex flex-wrap items-center gap-5">
                <button
                  type="button"
                  onClick={onReturnToWorkspace ?? (onOpenAuth ? () => onOpenAuth('signup') : onSignIn)}
                  disabled={!onReturnToWorkspace && signingIn}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {onReturnToWorkspace
                    ? 'Return to Workspace'
                    : signingIn
                      ? 'Opening workspace...'
                      : 'Open Agency Workspace'}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#compliance"
                  className="text-sm font-medium text-slate-700 hover:text-[#1D4ED8] whitespace-nowrap shrink-0"
                >
                  Explore compliance gates
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[300px] lg:min-h-[420px] rounded-xl overflow-hidden border border-slate-200 bg-white">
                <ImageWithFallback
                  src={HERO_IMG}
                  alt="Modern agency operations studio with glass partitions and slate desks"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* Full-Width 4-Column Quantitative Strip */}
          <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="p-6">
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">12 / 12</p>
              <p className="mt-1 text-xs font-medium text-slate-600">Enforced invariant gates (INV-0.1–10)</p>
            </div>
            <div className="p-6">
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">24h / 7d</p>
              <p className="mt-1 text-xs font-medium text-slate-600">Meta DM & single Private Reply limits</p>
            </div>
            <div className="p-6">
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">10,000</p>
              <p className="mt-1 text-xs font-medium text-slate-600">Daily YouTube PT-day quota tracked</p>
            </div>
            <div className="p-6">
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">0</p>
              <p className="mt-1 text-xs font-medium text-slate-600">Passwords, cookies, or proxies stored</p>
            </div>
          </div>
        </section>

        {/* Asymmetric Bento Capabilities */}
        <section id="capabilities" className="max-w-[1280px] mx-auto px-6 lg:px-10 py-16 lg:py-20 border-t border-slate-200">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#1D4ED8]">Core modules</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
              Built around one audited compliance spine
            </h2>
            <p className="mt-3 text-base text-slate-600">
              Every module reads and writes strictly within its tenant boundary, routing outbound actions through normalization, moderation, window checks, and quota budgets.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Marquee Card 1: Span 2 */}
            <article className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-7 p-8 flex flex-col justify-between">
                <div>
                  <p className="text-xs font-mono text-slate-500">01. SMM Publishing & Inbox</p>
                  <h3 className="mt-2 text-xl font-semibold text-slate-900">
                    Schedule posts and manage unified comments without risking account flags
                  </h3>
                  <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                    Draft campaigns across Instagram, Facebook, YouTube, TikTok, LinkedIn, and X with built-in client sign-off and an interactive API Explorer. Pre-audit TikTok uploads lock strictly to private visibility with watermark-free checks, and borderline replies route to human quarantine before dispatch.
                  </p>
                </div>
                <p className="mt-6 text-xs text-slate-500">
                  Client portal approval · Human quarantine queue · Official OAuth 2.0 &amp; API Explorer
                </p>
              </div>
              <div className="md:col-span-5 min-h-[220px] border-t md:border-t-0 md:border-l border-slate-200">
                <ImageWithFallback
                  src={SMM_IMG}
                  alt="Editorial planning grid and slate desk for social media scheduling"
                  className="w-full h-full object-cover"
                />
              </div>
            </article>

            {/* Card 2: Span 1 */}
            <article className="bg-white border border-slate-200 rounded-lg p-8 flex flex-col justify-between">
              <div>
                <p className="text-xs font-mono text-slate-500">02. Event-Triggered CRM</p>
                <h3 className="mt-2 text-xl font-semibold text-slate-900">
                  Turn verified comments into traceable pipeline deals
                </h3>
                <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                  Keyword rules run on normalized text so obfuscated queries match accurately. Every automated lead stores a non-null triggerEventId and flows directly into your five-stage Kanban pipeline.
                </p>
              </div>
              <p className="mt-6 text-xs text-slate-500">
                5-stage Kanban · Non-null trigger provenance · Live Firestore sync
              </p>
            </article>

            {/* Card 3: Span 1 */}
            <article className="bg-white border border-slate-200 rounded-lg p-8 flex flex-col justify-between">
              <div>
                <p className="text-xs font-mono text-slate-500">03. Agency HRM & Payroll</p>
                <h3 className="mt-2 text-xl font-semibold text-slate-900">
                  Staff attendance, tasks, and instant payroll export
                </h3>
                <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                  Track agency operators, record validated clock-in and clock-out shifts, assign platform-linked tasks, and export accurate gross-pay CSVs—completely independent of external social APIs.
                </p>
              </div>
              <p className="mt-6 text-xs text-slate-500">
                Validated shift math · Account-linked tasks · One-click CSV export
              </p>
            </article>

            {/* Marquee Card 4: Span 2 */}
            <article className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-5 min-h-[220px] border-b md:border-b-0 md:border-r border-slate-200 order-2 md:order-1">
                <ImageWithFallback
                  src={VAULT_IMG}
                  alt="Stacked frosted glass and titanium plates representing cryptographic isolation"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="md:col-span-7 p-8 flex flex-col justify-between order-1 md:order-2">
                <div>
                  <p className="text-xs font-mono text-slate-500">04. Cryptographic Vault & Guards</p>
                  <h3 className="mt-2 text-xl font-semibold text-slate-900">
                    Raw-body webhook checks, AES-256-GCM vaulting, and quota isolation
                  </h3>
                  <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                    Incoming webhooks verify X-Hub-Signature-256 in constant time before any JSON is parsed. OAuth access tokens are encrypted server-side into separate ciphertext, nonce, and auth tag columns—with zero plaintext logs.
                  </p>
                </div>
                <p className="mt-6 text-xs text-slate-500">
                  timingSafeEqual HMAC · Separate 100/day YouTube buckets · Gemini Step 4 review
                </p>
              </div>
            </article>
          </div>
        </section>

        {/* Compliance §14.4 Pipeline + Interactive Decision Tree Probe */}
        <section id="compliance" className="max-w-[1280px] mx-auto px-6 lg:px-10 py-16 lg:py-20 border-t border-slate-200">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-7">
              <p className="text-xs font-medium text-[#1D4ED8]">Verification standard</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
                Seven-step compliance check on every run
              </h2>
              <div className="mt-8 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
                {SEVEN_STEPS.map((step) => (
                  <div key={step.num} className="px-6 py-4 flex items-start gap-5">
                    <span className="font-mono text-xs font-semibold text-[#1D4ED8] pt-0.5 shrink-0">
                      {step.num}
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{step.title}</p>
                      <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">{step.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col justify-between gap-6">
              <div className="bg-white border border-slate-200 rounded-lg p-7 space-y-5">
                <div className="flex items-center gap-2">
                  <Scale className="w-4 h-4 text-[#1D4ED8]" />
                  <h3 className="text-base font-semibold text-slate-900">
                    Test the refusal boundary
                  </h3>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Enter any proposed automation or billing feature to check it live against Clearline&apos;s §11.2 decision tree before building.
                </p>

                <form onSubmit={(e) => void handleRunProbe(e)} className="space-y-3">
                  <input
                    type="text"
                    value={probeInput}
                    onChange={(e) => setProbeInput(e.target.value)}
                    placeholder="Describe a feature request..."
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                  />
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <button
                      type="button"
                      onClick={() => setProbeInput('Add an auto-like vote bot with proxy rotation')}
                      className="text-[#1D4ED8] hover:underline"
                    >
                      Vote bot
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => setProbeInput('Charge per 1000 followers on Stripe')}
                      className="text-[#1D4ED8] hover:underline"
                    >
                      Engagement billing
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => setProbeInput('Add client comment approval portal')}
                      className="text-[#1D4ED8] hover:underline"
                    >
                      Compliant feature
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={probeLoading}
                    className="w-full py-2.5 text-sm font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60"
                  >
                    {probeLoading ? 'Checking rules...' : 'Evaluate Request'}
                  </button>
                </form>

                {probeError && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-2.5">
                    {probeError}
                  </p>
                )}

                {probeResult && (
                  <div
                    className={`p-4 rounded-md border text-xs space-y-1.5 ${
                      probeResult.verdict === 'ALLOW'
                        ? 'bg-emerald-50/50 border-emerald-200 text-emerald-900'
                        : 'bg-red-50/50 border-red-200 text-red-900'
                    }`}
                  >
                    <p className="font-semibold uppercase">
                      {probeResult.verdict} · {probeResult.invariant}
                    </p>
                    <p className="leading-relaxed">{probeResult.response}</p>
                    {probeResult.compliantAlternative && (
                      <p className="text-slate-700 pt-1">
                        <strong>Compliant path:</strong> {probeResult.compliantAlternative}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-7">
                <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
                  <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
                  App Review artifacts included
                </div>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                  Includes downloadable CI invariant workflows, PostgreSQL RLS cross-tenant SQL tests, production Firestore rules, screencast scripts, and public HTTP 200 Privacy Policy and Data Deletion pages.
                </p>
                <div className="mt-4 flex items-center gap-4 text-xs font-medium">
                  <a href="/privacy" target="_blank" rel="noreferrer" className="text-[#1D4ED8] hover:underline">
                    View Privacy Policy
                  </a>
                  <a href="/data-deletion" target="_blank" rel="noreferrer" className="text-[#1D4ED8] hover:underline">
                    View Data Deletion
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Pricing Section (Software-only per INV-0.3) */}
        <section id="pricing" className="max-w-[1280px] mx-auto px-6 lg:px-10 py-16 lg:py-20 border-t border-slate-200">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#1D4ED8]">Pricing</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
              Seat and workspace billing built for Stripe compliance
            </h2>
            <p className="mt-3 text-base text-slate-600">
              Every plan bills for software seats, connected accounts, and workflow modules—never interaction counts or engagement packages.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 lg:grid-cols-3 gap-6">
            {BILLING_PLANS.map((plan) => (
              <div
                key={plan.id}
                className={`bg-white rounded-lg p-7 flex flex-col justify-between border ${
                  plan.id === 'agency' ? 'border-[#1D4ED8]' : 'border-slate-200'
                }`}
              >
                <div>
                  <p className="text-xs font-medium text-slate-500">{plan.audience}</p>
                  <h3 className="mt-1 text-lg font-semibold text-slate-900">{plan.name}</h3>
                  <p className="mt-4 text-3xl font-semibold font-mono tabular-nums text-slate-900">
                    {plan.priceMonthly}
                    {plan.priceMonthly !== 'Custom' && (
                      <span className="text-xs font-sans font-normal text-slate-500"> / month</span>
                    )}
                  </p>
                  <p className="mt-2 text-xs text-slate-600 leading-relaxed">{plan.description}</p>

                  <div className="mt-5 pt-5 border-t border-slate-200 space-y-2.5 text-xs text-slate-700">
                    <p className="font-mono tabular-nums text-slate-900 font-medium">
                      {plan.accountLimit} accounts · {plan.seatLimit} seats
                    </p>
                    {plan.features.map((f) => (
                      <div key={f} className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-[#1D4ED8] mt-0.5 shrink-0" />
                        <span>{f}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onReturnToWorkspace ?? (onOpenAuth ? () => onOpenAuth('signup') : onSignIn)}
                  disabled={!onReturnToWorkspace && signingIn}
                  className={`mt-7 w-full py-2.5 text-xs font-semibold rounded-md transition-colors ${
                    plan.id === 'agency'
                      ? 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                      : 'bg-white text-slate-800 border border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {onReturnToWorkspace ? 'Return to workspace' : `Start ${plan.id} workspace`}
                </button>
              </div>
            ))}
          </div>

          <div className="mt-6 bg-white border border-slate-200 rounded-lg divide-y md:divide-y-0 md:divide-x divide-slate-200 grid grid-cols-1 md:grid-cols-2">
            {BILLING_ADDONS.map((addon) => (
              <div key={addon.name} className="px-7 py-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{addon.name}</p>
                  <p className="text-xs text-slate-600 mt-0.5">{addon.description}</p>
                </div>
                <span className="text-sm font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap shrink-0">
                  {addon.price}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Testimonial + Review Lead Capture */}
        <section id="security" className="max-w-[1280px] mx-auto px-6 lg:px-10 py-16 lg:py-20 border-t border-slate-200">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-8 flex flex-col justify-between">
              <p className="text-lg leading-relaxed text-slate-900 font-medium">
                &ldquo;Before switching to Clearline, our team spent hours auditing client replies and quota limits across spreadsheets. Having every Meta window check, CRM lead trigger, and human quarantine gate enforced in one workspace cut review prep from days to under an hour.&rdquo;
              </p>
              <div className="mt-8 flex items-center gap-4 pt-6 border-t border-slate-200">
                <div className="w-12 h-12 rounded-full overflow-hidden border border-slate-200 shrink-0">
                  <ImageWithFallback
                    src={PORTRAIT_IMG}
                    alt="Claire Donovan, Director of Operations at Harborline Digital"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Claire Donovan</p>
                  <p className="text-xs text-slate-500">Director of Operations · Harborline Digital</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-8">
              <h3 className="text-lg font-semibold text-slate-900">Request an agency review walkthrough</h3>
              <p className="mt-1.5 text-sm text-slate-600">
                Preparing a Meta App Review, TikTok Direct Post audit, or YouTube quota extension? Leave your team details below.
              </p>

              {leadSubmitted ? (
                <div className="mt-6 p-5 bg-emerald-50/50 border border-emerald-200 rounded-md space-y-2">
                  <p className="text-sm font-semibold text-emerald-900">Request recorded</p>
                  <p className="text-xs text-emerald-800">
                    Thank you, {leadAgency}. We logged your walkthrough request for {leadEmail} ({leadTeamSize})
                    {leadRefId ? ` · Ref: ${leadRefId}` : ''}. You can sign in immediately above to test the full workspace.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setLeadSubmitted(false);
                      setLeadRefId(null);
                      setLeadEmail('');
                      setLeadAgency('');
                    }}
                    className="text-xs font-medium text-emerald-900 underline pt-1"
                  >
                    Submit another inquiry
                  </button>
                </div>
              ) : (
                <form onSubmit={(e) => void handleLeadSubmit(e)} className="mt-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="block">
                      <span className="text-xs font-medium text-slate-600">Work Email</span>
                      <input
                        type="email"
                        value={leadEmail}
                        onChange={(e) => setLeadEmail(e.target.value)}
                        placeholder="you@agency.com"
                        className="mt-1 w-full px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs font-medium text-slate-600">Agency Name</span>
                      <input
                        type="text"
                        value={leadAgency}
                        onChange={(e) => setLeadAgency(e.target.value)}
                        placeholder="Harborline Digital"
                        className="mt-1 w-full px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                      />
                    </label>
                  </div>
                  <label className="block">
                    <span className="text-xs font-medium text-slate-600">Workspace Size</span>
                    <select
                      value={leadTeamSize}
                      onChange={(e) => setLeadTeamSize(e.target.value)}
                      className="mt-1 w-full px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-md"
                    >
                      <option>1–4 seats</option>
                      <option>5–15 seats</option>
                      <option>16–50 seats</option>
                      <option>50+ seats</option>
                    </select>
                  </label>
                  {leadError && <p className="text-xs text-red-700">{leadError}</p>}
                  <button
                    type="submit"
                    disabled={leadSubmitting}
                    className="px-5 py-2.5 text-sm font-semibold bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
                  >
                    {leadSubmitting ? 'Submitting...' : 'Request Walkthrough'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Enterprise Footer */}
      <footer className="bg-white border-t border-slate-200">
        <div className="max-w-[1280px] mx-auto px-6 lg:px-10 py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-6">
            <span className="text-sm font-semibold text-slate-900">Clearline</span>
            <span>Compliance-first SMM, CRM & HRM</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#capabilities" className="hover:text-slate-900">Capabilities</a>
            <a href="#compliance" className="hover:text-slate-900">Compliance</a>
            <a href="#pricing" className="hover:text-slate-900">Pricing</a>
            <a href="#security" className="hover:text-slate-900">Request Walkthrough</a>
            <a href="/privacy" target="_blank" rel="noreferrer" className="hover:text-slate-900">Privacy Policy</a>
            <a href="/data-deletion" target="_blank" rel="noreferrer" className="hover:text-slate-900">Data Deletion</a>
            <span>&copy; 2026 Clearline</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
