import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  Briefcase,
  Clock,
  FileDown,
  FileSpreadsheet,
  GitCompare,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  ShieldAlert,
  X,
} from 'lucide-react';
import { auth, extractFriendlyFirestoreMessage } from './lib/firebase';
import {
  createCase,
  deleteSyntheticDemoCases,
  listAnnotationsForCase,
  listAuditLogs,
  listCases,
  listEventsForCase,
  listEvidenceForCase,
  listFlagsForCase,
  loadSyntheticDemoCase,
  updateCaseDetails,
} from './lib/database';
import {
  type AppSection,
  type AuditLogEntry,
  type CaseRecord,
  type CaseStatus,
  type CorrelationFlag,
  type EventAnnotation,
  type EventRecord,
  type EvidenceRecord,
} from './types/forensic';
import { AuthGate } from './components/AuthGate';
import { AuditLogView } from './components/AuditLogView';
import { CasesView } from './components/CasesView';
import { CorrelationView } from './components/CorrelationView';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { EvidenceView } from './components/EvidenceView';
import { RelationshipGraphView } from './components/RelationshipGraphView';
import { ReportsView } from './components/ReportsView';
import { TimelineView } from './components/TimelineView';

interface NavItem {
  id: AppSection;
  label: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'cases', label: 'Cases', icon: Briefcase },
  { id: 'evidence', label: 'Evidence', icon: FileSpreadsheet },
  { id: 'timeline', label: 'Timeline', icon: Clock },
  { id: 'correlation', label: 'Correlation', icon: GitCompare },
  { id: 'graph', label: 'Relationships', icon: Network },
  { id: 'reports', label: 'Reports', icon: FileDown },
  { id: 'audit', label: 'Audit Log', icon: History },
];

interface ToastNotice {
  message: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

function CaseTraceWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [section, setSection] = useState<AppSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [openCreateCaseModal, setOpenCreateCaseModal] = useState(false);

  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<EvidenceRecord[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [annotations, setAnnotations] = useState<EventAnnotation[]>([]);
  const [flags, setFlags] = useState<CorrelationFlag[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [loadingGlobal, setLoadingGlobal] = useState(false);
  const [caseBusy, setCaseBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [notice, setNotice] = useState<ToastNotice | null>(null);

  const notify = useCallback(
    (message: string, tone: ToastNotice['tone'] = 'info') => {
      setNotice({ message, tone });
    },
    []
  );

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 5500);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setCases([]);
        setActiveCaseId(null);
        setEvidence([]);
        setEvents([]);
        setAnnotations([]);
        setFlags([]);
        setAuditLogs([]);
      }
    });
    return unsub;
  }, []);

  const refreshGlobalData = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoadingGlobal(true);
    try {
      const [loadedCases, loadedLogs] = await Promise.all([
        listCases(),
        listAuditLogs(150),
      ]);
      setCases(loadedCases);
      setAuditLogs(loadedLogs);
      setActiveCaseId((prev) => {
        if (prev && loadedCases.some((c) => c.caseId === prev)) return prev;
        return loadedCases[0]?.caseId ?? null;
      });
    } catch (err) {
      notify(extractFriendlyFirestoreMessage(err), 'error');
    } finally {
      setLoadingGlobal(false);
    }
  }, [notify]);

  const refreshCaseDetail = useCallback(
    async (caseId: string | null) => {
      if (!auth.currentUser || !caseId) {
        setEvidence([]);
        setEvents([]);
        setAnnotations([]);
        setFlags([]);
        return;
      }
      try {
        const [ev, evt, ann, flg] = await Promise.all([
          listEvidenceForCase(caseId),
          listEventsForCase(caseId),
          listAnnotationsForCase(caseId),
          listFlagsForCase(caseId),
        ]);
        setEvidence(ev);
        setEvents(evt);
        setAnnotations(ann);
        setFlags(flg);
      } catch (err) {
        notify(extractFriendlyFirestoreMessage(err), 'error');
      }
    },
    [notify]
  );

  useEffect(() => {
    if (authReady && user?.uid) {
      void refreshGlobalData();
    }
  }, [authReady, user?.uid, refreshGlobalData]);

  useEffect(() => {
    if (authReady && user?.uid) {
      void refreshCaseDetail(activeCaseId);
    }
  }, [authReady, user?.uid, activeCaseId, refreshCaseDetail]);

  const activeCase = cases.find((c) => c.caseId === activeCaseId) ?? null;

  const handleSelectCase = (caseId: string, navigateTo?: AppSection) => {
    setActiveCaseId(caseId);
    if (navigateTo) setSection(navigateTo);
    setMobileNavOpen(false);
  };

  const handleCreateCase = async (data: {
    title: string;
    description: string;
    incidentDate: string;
    status: CaseStatus;
    investigatorNotes: string;
  }) => {
    setCaseBusy(true);
    try {
      const created = await createCase(data);
      await refreshGlobalData();
      setActiveCaseId(created.caseId);
      notify(`Created case ${created.caseId}.`, 'success');
    } catch (err) {
      const msg = extractFriendlyFirestoreMessage(err);
      notify(msg, 'error');
      throw new Error(msg);
    } finally {
      setCaseBusy(false);
    }
  };

  const handleUpdateCase = async (
    caseRecord: CaseRecord,
    updates: {
      title: string;
      description: string;
      incidentDate: string;
      status: CaseStatus;
      investigatorNotes: string;
    }
  ) => {
    setCaseBusy(true);
    try {
      await updateCaseDetails(caseRecord, updates);
      await refreshGlobalData();
      notify(
        updates.status === 'archived' && caseRecord.status !== 'archived'
          ? `Archived case ${caseRecord.caseId}.`
          : `Updated case ${caseRecord.caseId}.`,
        'success'
      );
    } catch (err) {
      const msg = extractFriendlyFirestoreMessage(err);
      notify(msg, 'error');
      throw new Error(msg);
    } finally {
      setCaseBusy(false);
    }
  };

  const handleLoadDemo = async () => {
    setDemoBusy(true);
    try {
      const demoId = await loadSyntheticDemoCase();
      await refreshGlobalData();
      setActiveCaseId(demoId);
      await refreshCaseDetail(demoId);
      notify(
        `Loaded synthetic demo case ${demoId} with 3 CSV sources and correlation flags.`,
        'success'
      );
    } catch (err) {
      notify(extractFriendlyFirestoreMessage(err), 'error');
    } finally {
      setDemoBusy(false);
    }
  };

  const handleDeleteDemo = async () => {
    setDemoBusy(true);
    try {
      const count = await deleteSyntheticDemoCases();
      await refreshGlobalData();
      notify(
        count > 0
          ? `Removed ${count} synthetic demo case(s). User-created cases were left untouched.`
          : 'No synthetic demo cases found.',
        'info'
      );
    } catch (err) {
      notify(extractFriendlyFirestoreMessage(err), 'error');
    } finally {
      setDemoBusy(false);
    }
  };

  const handleFullCaseRefresh = async () => {
    await Promise.all([refreshGlobalData(), refreshCaseDetail(activeCaseId)]);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B1120] flex items-center justify-center">
        <p className="text-sm text-slate-400">Initializing CaseTrace…</p>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-5 py-5 border-b border-[#1E2D45]">
        <span className="text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap">
          CaseTrace
        </span>
      </div>

      {/* Active Case Switcher */}
      <div className="px-4 py-3.5 border-b border-[#1E2D45]">
        <label className="block text-[11px] font-medium text-slate-400 mb-1.5">
          Active Case
        </label>
        <select
          value={activeCaseId || ''}
          onChange={(e) => setActiveCaseId(e.target.value || null)}
          className="w-full px-2.5 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 focus:outline-none focus:border-blue-500"
        >
          {cases.length === 0 ? (
            <option value="">No cases yet</option>
          ) : (
            cases.map((c) => (
              <option key={c.caseId} value={c.caseId}>
                {c.caseId} — {c.title.slice(0, 26)}
              </option>
            ))
          )}
        </select>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#1A253B] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-[#151E31]'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-400' : 'text-slate-500'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="p-4 border-t border-[#1E2D45] space-y-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-200 truncate">
            {user.displayName || 'Investigator'}
          </p>
          <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={() => void signOut(auth)}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-slate-100 bg-[#0B1120] hover:bg-[#151E31] border border-[#1E2D45] rounded-md transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-[#111827] border-r border-[#1E2D45] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-[#111827] border-r border-[#1E2D45] h-full relative z-10">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-100 p-1"
              aria-label="Close navigation"
            >
              <X className="w-4 h-4" />
            </button>
            {sidebarContent}
          </div>
          <div
            className="flex-1 bg-black/60"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (compact, clean) */}
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 bg-[#0B1120]/95 backdrop-blur border-b border-[#1E2D45] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 text-slate-300 hover:text-white rounded-md hover:bg-[#151E31]"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs min-w-0 truncate">
              <span className="text-slate-400 whitespace-nowrap">
                {NAV_ITEMS.find((n) => n.id === section)?.label}
              </span>
              {activeCase && (
                <>
                  <span className="text-slate-600" aria-hidden="true">/</span>
                  <span className="font-mono text-blue-400 truncate">
                    {activeCase.caseId}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeCase?.isDemo && (
              <span className="text-[11px] font-medium text-amber-300 whitespace-nowrap">
                Synthetic Demo
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setSection('cases');
                setOpenCreateCaseModal(true);
              }}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              New Case
            </button>
          </div>
        </header>

        {/* Inline Toast Banner */}
        {notice && (
          <div className="px-4 sm:px-6 pt-4">
            <div
              className={`max-w-7xl mx-auto px-4 py-2.5 rounded-md border text-xs flex items-center justify-between gap-4 ${
                notice.tone === 'success'
                  ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
                  : notice.tone === 'warning'
                  ? 'bg-amber-950/40 border-amber-800/60 text-amber-200'
                  : notice.tone === 'error'
                  ? 'bg-rose-950/40 border-rose-800/60 text-rose-200'
                  : 'bg-blue-950/40 border-blue-800/60 text-blue-200'
              }`}
            >
              <span>{notice.message}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-current opacity-80 hover:opacity-100 shrink-0"
                aria-label="Dismiss message"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Active Module Viewport */}
        <main className="flex-1 px-4 sm:px-6 py-6">
          <div className="max-w-7xl mx-auto">
            {section === 'dashboard' && (
              <DashboardView
                cases={cases}
                activeCase={activeCase}
                activeCaseEvents={events}
                activeCaseFlags={flags}
                auditLogs={auditLogs}
                loading={loadingGlobal}
                demoBusy={demoBusy}
                onSelectCase={handleSelectCase}
                onOpenNewCase={() => {
                  setSection('cases');
                  setOpenCreateCaseModal(true);
                }}
                onLoadDemo={() => void handleLoadDemo()}
                onDeleteDemo={() => void handleDeleteDemo()}
              />
            )}

            {section === 'cases' && (
              <CasesView
                cases={cases}
                activeCaseId={activeCaseId}
                busy={caseBusy}
                openCreateInitially={openCreateCaseModal}
                onCloseCreateInitially={() => setOpenCreateCaseModal(false)}
                onCreateCase={handleCreateCase}
                onUpdateCase={handleUpdateCase}
                onSelectCase={handleSelectCase}
              />
            )}

            {section === 'evidence' && (
              <EvidenceView
                activeCase={activeCase}
                evidence={evidence}
                events={events}
                onRefreshCaseData={handleFullCaseRefresh}
                onNotify={notify}
              />
            )}

            {section === 'timeline' && (
              <TimelineView
                activeCase={activeCase}
                events={events}
                annotations={annotations}
                onRefreshCaseData={handleFullCaseRefresh}
                onNotify={notify}
              />
            )}

            {section === 'correlation' && (
              <CorrelationView
                activeCase={activeCase}
                events={events}
                flags={flags}
                onRefreshCaseData={handleFullCaseRefresh}
                onNotify={notify}
              />
            )}

            {section === 'graph' && (
              <RelationshipGraphView activeCase={activeCase} events={events} />
            )}

            {section === 'reports' && (
              <ReportsView
                activeCase={activeCase}
                evidence={evidence}
                events={events}
                annotations={annotations}
                flags={flags}
                userEmail={user.email || ''}
                onRefreshCaseList={handleFullCaseRefresh}
                onNotify={notify}
              />
            )}

            {section === 'audit' && <AuditLogView logs={auditLogs} loading={loadingGlobal} />}
          </div>
        </main>

        {/* Quiet Forensic Prototype Disclaimer Footer */}
        <footer className="px-4 sm:px-6 py-4 border-t border-[#1E2D45] bg-[#0B1120]">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-500">
            <p className="flex items-center gap-2">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-500/80 shrink-0" />
              <span>
                Investigation-support prototype — not a certified forensic evidence system. Events are source observations, not established facts.
              </span>
            </p>
            <span className="whitespace-nowrap">CaseTrace</span>
          </div>
        </footer>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CaseTraceWorkspace />
    </ErrorBoundary>
  );
}
