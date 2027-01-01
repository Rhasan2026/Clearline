import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query } from 'firebase/firestore';
import {
  LayoutDashboard,
  CalendarDays,
  Inbox,
  Kanban,
  Users,
  SlidersHorizontal,
  KeyRound,
  CheckSquare,
  CreditCard,
  FileCode2,
  LogOut,
  Menu,
  X,
  ArrowUpRight,
  Settings,
  BarChart3,
  Terminal,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType, testConnection } from './lib/firebase';
import type {
  AutomationRule,
  ComplianceIncident,
  CrmContact,
  CrmDeal,
  HrmAttendance,
  HrmEmployee,
  HrmTask,
  NavSection,
  Organization,
  OrgMember,
  OutboundAction,
  QuotaUsage,
  ScheduledPost,
  SocialAccount,
  WebhookLog,
} from './lib/types';
import { bootstrapUserWorkspace, loadSampleWorkspace } from './lib/workspaceData';
import { LandingPage } from './components/LandingPage';
import { OverviewDemoView } from './components/OverviewDemoView';
import { CalendarView } from './components/CalendarView';
import { InboxQuarantineView } from './components/InboxQuarantineView';
import { CrmKanbanView } from './components/CrmKanbanView';
import { HrmPayrollView } from './components/HrmPayrollView';
import { RulesFilterView } from './components/RulesFilterView';
import { AccountsVaultView } from './components/AccountsVaultView';
import { ClientPortalView } from './components/ClientPortalView';
import { BillingView } from './components/BillingView';
import { BlueprintReviewView } from './components/BlueprintReviewView';
import { SettingsView } from './components/SettingsView';
import { AnalyticsView } from './components/AnalyticsView';
import { ApiExplorerView } from './components/ApiExplorerView';
import { AuthModal, type AuthMode } from './components/AuthModal';
import { VerifyEmailGate } from './components/VerifyEmailGate';
import { mapAuthError } from './lib/authErrors';

interface NavGroup {
  label: string;
  items: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { id: 'overview', label: 'Overview & Demo', icon: LayoutDashboard },
      { id: 'analytics', label: 'Analytics & Reports', icon: BarChart3 },
      { id: 'calendar', label: 'Content Calendar', icon: CalendarDays },
      { id: 'inbox', label: 'Inbox & Quarantine', icon: Inbox },
      { id: 'crm', label: 'CRM Pipeline', icon: Kanban },
      { id: 'hrm', label: 'HRM & Payroll', icon: Users },
    ],
  },
  {
    label: 'Automation & Vault',
    items: [
      { id: 'rules', label: 'Rules & Filter Lab', icon: SlidersHorizontal },
      { id: 'accounts', label: 'Accounts & Quota', icon: KeyRound },
      { id: 'explorer', label: 'API Explorer', icon: Terminal },
      { id: 'portal', label: 'Client Portal', icon: CheckSquare },
    ],
  },
  {
    label: 'Governance',
    items: [
      { id: 'billing', label: 'Billing', icon: CreditCard },
      { id: 'blueprint', label: 'Blueprint & Review', icon: FileCode2 },
      { id: 'settings', label: 'Settings & Team', icon: Settings },
    ],
  },
];

const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);
const VALID_NAV_IDS = new Set<NavSection>(NAV_ITEMS.map((i) => i.id));

function parseRouteFromHash(): { nav: NavSection; landing: boolean } {
  if (typeof window === 'undefined') return { nav: 'overview', landing: false };
  const raw = window.location.hash.replace(/^#\/?/, '').split('?')[0].trim().toLowerCase();
  if (raw === 'landing') return { nav: 'overview', landing: true };
  if (VALID_NAV_IDS.has(raw as NavSection)) return { nav: raw as NavSection, landing: false };
  return { nav: 'overview', landing: false };
}

function BrandMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true" className="shrink-0">
      <rect x="2" y="2" width="16" height="16" rx="4" fill="#1D4ED8" />
      <path d="M6.2 10.2L8.9 12.9L13.8 7.5" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [org, setOrg] = useState<Organization | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [activeNav, setActiveNav] = useState<NavSection>(() => parseRouteFromHash().nav);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [previewLanding, setPreviewLanding] = useState<boolean>(() => parseRouteFromHash().landing);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [notice, setNotice] = useState<{ msg: string; tone: 'ok' | 'err' } | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthMode>('signin');
  const [emailVerifiedFlag, setEmailVerifiedFlag] = useState(false);

  const openAuthModal = useCallback((mode: AuthMode = 'signin') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);

  const navigateTo = useCallback((section: NavSection) => {
    setActiveNav(section);
    setPreviewLanding(false);
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined' && window.location.hash !== `#/${section}`) {
      window.location.hash = `#/${section}`;
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const openLandingPreview = useCallback(() => {
    setPreviewLanding(true);
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined' && window.location.hash !== '#/landing') {
      window.location.hash = '#/landing';
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const next = parseRouteFromHash();
      // Preserve in-page landing anchors like #pricing or #capabilities while viewing landing
      const rawHash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
      if (['top', 'capabilities', 'compliance', 'pricing', 'security'].includes(rawHash)) {
        return;
      }
      setActiveNav(next.nav);
      setPreviewLanding(next.landing);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Live bounded Firestore collections
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [posts, setPosts] = useState<ScheduledPost[]>([]);
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLog[]>([]);
  const [contacts, setContacts] = useState<CrmContact[]>([]);
  const [deals, setDeals] = useState<CrmDeal[]>([]);
  const [employees, setEmployees] = useState<HrmEmployee[]>([]);
  const [attendance, setAttendance] = useState<HrmAttendance[]>([]);
  const [tasks, setTasks] = useState<HrmTask[]>([]);
  const [outboundActions, setOutboundActions] = useState<OutboundAction[]>([]);
  const [quotaUsage, setQuotaUsage] = useState<QuotaUsage[]>([]);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [incidents, setIncidents] = useState<ComplianceIncident[]>([]);

  const notify = useCallback((msg: string, tone: 'ok' | 'err' = 'ok') => {
    setNotice({ msg, tone });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    void testConnection();
    void fetch('/api/health')
      .then((r) => r.json())
      .then((d: { capabilities?: { geminiModerationConfigured?: boolean } }) => {
        setGeminiConfigured(Boolean(d.capabilities?.geminiModerationConfigured));
      })
      .catch(() => setGeminiConfigured(false));
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setEmailVerifiedFlag(Boolean(currentUser?.emailVerified));
      setAuthReady(true);
      if (!currentUser) {
        setOrg(null);
        setBootError(null);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !user || !emailVerifiedFlag) return;
    let active = true;
    setBootError(null);
    void bootstrapUserWorkspace(user)
      .then(({ org: loadedOrg }) => {
        if (active) setOrg(loadedOrg);
      })
      .catch((err) => {
        if (active) setBootError(err instanceof Error ? err.message : 'Unable to initialize workspace.');
      });
    return () => {
      active = false;
    };
  }, [authReady, user, emailVerifiedFlag]);

  // Attach bounded real-time Firestore listeners once authenticated and org is resolved
  const orgId = org?.id;
  useEffect(() => {
    if (!authReady || !user || !emailVerifiedFlag || !orgId) return;

    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'orgs', orgId),
        (snap) => {
          if (snap.exists()) {
            setOrg({ id: snap.id, ...(snap.data() as Omit<Organization, 'id'>) });
          }
        },
        (error) => handleFirestoreError(error, OperationType.GET, `orgs/${orgId}`),
      ),
    );

    const bindCollection = <T extends { id: string }>(
      sub: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      maxDocs = 50,
    ) => {
      const colPath = `orgs/${orgId}/${sub}`;
      const q = query(collection(db, 'orgs', orgId, sub), limit(maxDocs));
      unsubs.push(
        onSnapshot(
          q,
          (snap) => {
            setter(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<T, 'id'>) }) as T));
          },
          (error) => handleFirestoreError(error, OperationType.LIST, colPath),
        ),
      );
    };

    bindCollection<SocialAccount>('socialAccounts', setAccounts);
    bindCollection<ScheduledPost>('scheduledPosts', setPosts);
    bindCollection<AutomationRule>('automationRules', setRules);
    bindCollection<WebhookLog>('webhookLogs', setWebhookLogs);
    bindCollection<CrmContact>('crmContacts', setContacts);
    bindCollection<CrmDeal>('crmDeals', setDeals);
    bindCollection<HrmEmployee>('hrmEmployees', setEmployees);
    bindCollection<HrmAttendance>('hrmAttendance', setAttendance);
    bindCollection<HrmTask>('hrmTasks', setTasks);
    bindCollection<OutboundAction>('outboundActions', setOutboundActions);
    bindCollection<QuotaUsage>('quotaUsage', setQuotaUsage, 20);
    bindCollection<OrgMember>('members', setMembers, 50);
    bindCollection<ComplianceIncident>('incidents', setIncidents, 50);

    return () => {
      for (const u of unsubs) u();
    };
  }, [authReady, user, emailVerifiedFlag, orgId]);

  async function handleGoogleSignIn() {
    setSigningIn(true);
    setBootError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setBootError(mapAuthError(err, 'google'));
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSeedSample() {
    if (!org || !user) return;
    setSeeding(true);
    try {
      await loadSampleWorkspace(org.id, user.uid);
      notify('Sample agency workspace loaded into Firestore.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load sample workspace.', 'err');
    } finally {
      setSeeding(false);
    }
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Loading Clearline workspace...</div>
      </div>
    );
  }

  if (!user || previewLanding) {
    return (
      <>
        <LandingPage
          onSignIn={() => void handleGoogleSignIn()}
          onOpenAuth={(mode) => openAuthModal(mode)}
          signingIn={signingIn}
          authError={bootError}
          onReturnToWorkspace={user ? () => navigateTo(activeNav) : undefined}
        />
        <AuthModal
          open={authModalOpen}
          initialMode={authModalMode}
          onClose={() => setAuthModalOpen(false)}
          onSuccess={() => {
            setAuthModalOpen(false);
            setPreviewLanding(false);
          }}
        />
      </>
    );
  }

  if (!emailVerifiedFlag) {
    return <VerifyEmailGate user={user} onVerified={() => setEmailVerifiedFlag(true)} />;
  }

  if (!org) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-lg p-6 space-y-3">
          <p className="text-sm font-medium text-slate-900">
            {bootError ? 'Workspace setup interrupted' : 'Preparing organization workspace...'}
          </p>
          {bootError && (
            <>
              <p className="text-xs font-mono text-red-700 break-words">{bootError}</p>
              <button
                type="button"
                onClick={() => void signOut(auth)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
              >
                Sign out
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  const activeItem = NAV_ITEMS.find((i) => i.id === activeNav) || NAV_ITEMS[0];
  const activeGroup = NAV_GROUPS.find((g) => g.items.some((i) => i.id === activeNav));
  const quarantinedCount = outboundActions.filter((a) => a.filterStatus === 'quarantined').length;
  const currentRole =
    members.find((m) => m.uid === user.uid)?.role ??
    (org.ownerUid === user.uid ? 'owner' : 'agent');
  const userInitials = (user.displayName || user.email || 'U')
    .split(/[\s.@_-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        <div className="h-14 px-5 border-b border-slate-200 flex items-center">
          <button
            type="button"
            onClick={() => navigateTo('overview')}
            className="inline-flex items-center gap-2.5 text-left hover:opacity-90 transition-opacity"
          >
            <BrandMark />
            <span className="text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              Clearline
            </span>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Workspace navigation">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              <p className="px-3 mb-1.5 text-[11px] font-medium text-slate-400">
                {group.label}
              </p>
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 truncate">
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#1D4ED8]' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'inbox' && quarantinedCount > 0 && (
                      <span className="text-xs font-mono tabular-nums text-amber-700 font-semibold">
                        {quarantinedCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-2.5">
          <button
            type="button"
            onClick={openLandingPreview}
            className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-600 rounded-md hover:bg-slate-50 hover:text-slate-900 transition-colors"
          >
            <span>Public landing page</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
          </button>

          <div className="px-2 pt-2 border-t border-slate-100 flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-[11px] font-semibold text-slate-700 shrink-0">
              {userInitials || 'U'}
            </div>
            <div className="min-w-0 text-xs">
              <p className="font-medium text-slate-900 truncate">{org.name}</p>
              <p className="text-slate-500 truncate">{user.email}</p>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/30" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-50 w-72 max-w-[85vw] bg-white h-full border-r border-slate-200 flex flex-col">
            <div className="h-14 px-5 border-b border-slate-200 flex items-center justify-between">
              <div className="inline-flex items-center gap-2.5">
                <BrandMark />
                <span className="text-base font-semibold text-slate-900">Clearline</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Mobile workspace navigation">
              {NAV_GROUPS.map((group) => (
                <div key={group.label} className="space-y-1">
                  <p className="px-3 mb-1.5 text-[11px] font-medium text-slate-400">
                    {group.label}
                  </p>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeNav === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => navigateTo(item.id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium rounded-md ${
                          isActive
                            ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 truncate">
                          <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#1D4ED8]' : 'text-slate-400'}`} />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.id === 'inbox' && quarantinedCount > 0 && (
                          <span className="text-xs font-mono tabular-nums text-amber-700 font-semibold">
                            {quarantinedCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
            <div className="p-3 border-t border-slate-200 space-y-2.5">
              <button
                type="button"
                onClick={openLandingPreview}
                className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-600 rounded-md hover:bg-slate-50"
              >
                <span>Public landing page</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
              </button>
              <div className="px-2 pt-2 border-t border-slate-100 text-xs">
                <p className="font-medium text-slate-900 truncate">{org.name}</p>
                <p className="text-slate-500 truncate">{user.email}</p>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 px-4 sm:px-8 bg-white border-b border-slate-200 sticky top-0 z-20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 whitespace-nowrap">
              <span className="text-slate-500 hidden sm:inline truncate max-w-[160px]">{org.name}</span>
              {activeGroup && (
                <>
                  <span className="text-slate-300 hidden md:inline">/</span>
                  <span className="text-slate-500 hidden md:inline">{activeGroup.label}</span>
                </>
              )}
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 truncate">{activeItem.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span className="hidden sm:inline text-xs font-medium text-slate-500 capitalize whitespace-nowrap">
              {org.subscriptionTier} plan · {currentRole}
            </span>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </header>

        {notice && (
          <div className="px-4 sm:px-8 pt-4">
            <div
              className={`px-4 py-2.5 rounded-md border text-xs flex items-center justify-between gap-4 ${
                notice.tone === 'err'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <span>{notice.msg}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-xs font-medium opacity-70 hover:opacity-100 whitespace-nowrap shrink-0"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-8 max-w-[1280px] w-full mx-auto">
          {activeNav === 'overview' && (
            <OverviewDemoView
              org={org}
              uid={user.uid}
              accounts={accounts}
              contacts={contacts}
              outboundActions={outboundActions}
              webhookLogs={webhookLogs}
              quotaUsage={quotaUsage}
              geminiConfigured={geminiConfigured}
              onSeedSample={handleSeedSample}
              seeding={seeding}
              onNavigate={navigateTo}
              onNotify={notify}
            />
          )}
          {activeNav === 'analytics' && (
            <AnalyticsView
              org={org}
              accounts={accounts}
              posts={posts}
              rules={rules}
              webhookLogs={webhookLogs}
              outboundActions={outboundActions}
              contacts={contacts}
              deals={deals}
              employees={employees}
              attendance={attendance}
              tasks={tasks}
              incidents={incidents}
              onNotify={notify}
            />
          )}
          {activeNav === 'calendar' && (
            <CalendarView
              org={org}
              uid={user.uid}
              posts={posts}
              accounts={accounts}
              quotaUsage={quotaUsage}
              onNotify={notify}
            />
          )}
          {activeNav === 'inbox' && (
            <InboxQuarantineView
              org={org}
              accounts={accounts}
              outboundActions={outboundActions}
              webhookLogs={webhookLogs}
              quotaUsage={quotaUsage}
              onNotify={notify}
            />
          )}
          {activeNav === 'crm' && (
            <CrmKanbanView org={org} contacts={contacts} deals={deals} onNotify={notify} />
          )}
          {activeNav === 'hrm' && (
            <HrmPayrollView
              org={org}
              employees={employees}
              attendance={attendance}
              tasks={tasks}
              onNotify={notify}
            />
          )}
          {activeNav === 'rules' && (
            <RulesFilterView
              org={org}
              uid={user.uid}
              accounts={accounts}
              rules={rules}
              quotaUsage={quotaUsage}
              geminiConfigured={geminiConfigured}
              onNotify={notify}
            />
          )}
          {activeNav === 'accounts' && (
            <AccountsVaultView
              org={org}
              uid={user.uid}
              accounts={accounts}
              quotaUsage={quotaUsage}
              onNotify={notify}
            />
          )}
          {activeNav === 'explorer' && <ApiExplorerView onNotify={notify} />}
          {activeNav === 'portal' && (
            <ClientPortalView org={org} posts={posts} onNavigate={navigateTo} onNotify={notify} />
          )}
          {activeNav === 'billing' && <BillingView org={org} accounts={accounts} onNotify={notify} />}
          {activeNav === 'blueprint' && <BlueprintReviewView />}
          {activeNav === 'settings' && (
            <SettingsView
              org={org}
              currentUid={user.uid}
              userEmail={user.email || ''}
              userEmailVerified={emailVerifiedFlag}
              userProviders={user.providerData.map((p) => p.providerId)}
              members={members}
              incidents={incidents}
              accounts={accounts}
              posts={posts}
              rules={rules}
              contacts={contacts}
              deals={deals}
              employees={employees}
              attendance={attendance}
              tasks={tasks}
              outboundActions={outboundActions}
              webhookLogs={webhookLogs}
              quotaUsage={quotaUsage}
              onNotify={notify}
            />
          )}
        </main>
      </div>
    </div>
  );
}
