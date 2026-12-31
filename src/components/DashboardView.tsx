import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Database, FolderPlus, Trash2 } from 'lucide-react';
import {
  type AppSection,
  type AuditLogEntry,
  type CaseRecord,
  type CorrelationFlag,
  type EventRecord,
} from '../types/forensic';
import { formatFirestoreTimestamp } from '../lib/forensics';

interface DashboardViewProps {
  cases: CaseRecord[];
  activeCase: CaseRecord | null;
  activeCaseEvents: EventRecord[];
  activeCaseFlags: CorrelationFlag[];
  auditLogs: AuditLogEntry[];
  loading: boolean;
  demoBusy: boolean;
  onSelectCase: (caseId: string, navigateTo?: AppSection) => void;
  onOpenNewCase: () => void;
  onLoadDemo: () => void;
  onDeleteDemo: () => void;
}

export function DashboardView({
  cases,
  activeCase,
  activeCaseEvents,
  activeCaseFlags,
  auditLogs,
  loading,
  demoBusy,
  onSelectCase,
  onOpenNewCase,
  onLoadDemo,
  onDeleteDemo,
}: DashboardViewProps) {
  const stats = useMemo(() => {
    const totalCases = cases.length;
    const activeCases = cases.filter((c) => c.status === 'active' || c.status === 'under_review').length;
    const totalEvidence = cases.reduce((sum, c) => sum + (c.evidenceCount || 0), 0);
    const totalEvents = cases.reduce((sum, c) => sum + (c.eventCount || 0), 0);
    const pendingFlags = cases.reduce((sum, c) => sum + (c.pendingFlagCount || 0), 0);
    return { totalCases, activeCases, totalEvidence, totalEvents, pendingFlags };
  }, [cases]);

  const hasDemoCase = useMemo(() => cases.some((c) => c.isDemo), [cases]);

  // Build real timeline density chart from the active case's valid timestamped events
  const timelineChartData = useMemo(() => {
    const valid = activeCaseEvents.filter(
      (e) => e.hasValidTimestamp && typeof e.parsedEpochMs === 'number'
    );
    if (valid.length === 0) return [];

    const sorted = [...valid].sort((a, b) => (a.parsedEpochMs ?? 0) - (b.parsedEpochMs ?? 0));
    const minMs = sorted[0].parsedEpochMs ?? 0;
    const maxMs = sorted[sorted.length - 1].parsedEpochMs ?? 0;
    const spanMs = Math.max(maxMs - minMs, 60_000);
    const spanHours = spanMs / 3_600_000;

    const bucketMap = new Map<string, { label: string; count: number; sortKey: number }>();

    for (const ev of sorted) {
      const d = new Date(ev.parsedEpochMs ?? 0);
      let label: string;
      let sortKey: number;
      if (spanHours <= 2) {
        // Bucket by 5-minute window
        const mins = Math.floor(d.getUTCMinutes() / 5) * 5;
        label = `${String(d.getUTCHours()).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
        sortKey = d.setUTCMinutes(mins, 0, 0);
      } else if (spanHours <= 48) {
        // Bucket by hour
        label = `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:00`;
        sortKey = d.setUTCMinutes(0, 0, 0);
      } else {
        // Bucket by day
        label = d.toISOString().slice(0, 10);
        sortKey = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      }
      const existing = bucketMap.get(label);
      if (existing) {
        existing.count += 1;
      } else {
        bucketMap.set(label, { label, count: 1, sortKey });
      }
    }

    return Array.from(bucketMap.values()).sort((a, b) => a.sortKey - b.sortKey);
  }, [activeCaseEvents]);

  const latestCases = useMemo(() => cases.slice(0, 5), [cases]);
  const recentActivity = useMemo(() => auditLogs.slice(0, 8), [auditLogs]);

  const highFlagsCount = useMemo(
    () => activeCaseFlags.filter((f) => f.severity === 'high' && f.reviewStatus === 'pending').length,
    [activeCaseFlags]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">
            Investigation Command Overview
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Live summary computed directly from stored Cloud Firestore records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!hasDemoCase ? (
            <button
              type="button"
              onClick={onLoadDemo}
              disabled={demoBusy}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#151E31] border border-[#25344F] hover:bg-[#1A253B] rounded-md transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5 text-amber-400" />
              {demoBusy ? 'Loading Demo…' : 'Load Synthetic Demo'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onDeleteDemo}
              disabled={demoBusy}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-amber-300 bg-amber-950/30 border border-amber-800/50 hover:bg-amber-950/50 rounded-md transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {demoBusy ? 'Removing…' : 'Delete Demo Data'}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenNewCase}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md transition-colors whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            New Case
          </button>
        </div>
      </div>

      {/* Stored KPI Row — single-level hairline border surface */}
      <div className="grid grid-cols-2 lg:grid-cols-5 bg-[#111827] border border-[#1E2D45] rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[#1E2D45]">
        <div className="p-4">
          <p className="text-xs text-slate-400">Total Cases</p>
          <p className="text-2xl font-semibold text-slate-100 mt-1 font-mono tabular-nums">
            {loading ? '—' : stats.totalCases}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-400">Active Investigations</p>
          <p className="text-2xl font-semibold text-slate-100 mt-1 font-mono tabular-nums">
            {loading ? '—' : stats.activeCases}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-400">Evidence Files</p>
          <p className="text-2xl font-semibold text-slate-100 mt-1 font-mono tabular-nums">
            {loading ? '—' : stats.totalEvidence}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-400">Recorded Events</p>
          <p className="text-2xl font-semibold text-slate-100 mt-1 font-mono tabular-nums">
            {loading ? '—' : stats.totalEvents}
          </p>
        </div>
        <div className="p-4 col-span-2 lg:col-span-1">
          <p className="text-xs text-slate-400">Pending Flags</p>
          <p
            className={`text-2xl font-semibold mt-1 font-mono tabular-nums ${
              stats.pendingFlags > 0 ? 'text-amber-400' : 'text-slate-100'
            }`}
          >
            {loading ? '—' : stats.pendingFlags}
          </p>
        </div>
      </div>

      {/* Main Split: Timeline Overview Chart + Active Case Context */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 bg-[#111827] border border-[#1E2D45] rounded-lg p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#1E2D45]">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Timeline Overview</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {activeCase
                  ? `${activeCase.caseId} · ${activeCase.title}`
                  : 'Select or create a case to inspect event distribution'}
              </p>
            </div>
            {activeCase && (
              <button
                type="button"
                onClick={() => onSelectCase(activeCase.caseId, 'timeline')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
              >
                Open Timeline
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex-1 min-h-[240px] pt-4">
            {timelineChartData.length === 0 ? (
              <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center px-4">
                <p className="text-sm text-slate-300">No timestamped event observations yet</p>
                <p className="text-xs text-slate-500 mt-1 max-w-sm">
                  {activeCase
                    ? 'Upload a structured CSV evidence file and import its records to populate the chronological overview.'
                    : 'Create an investigation case or load the clearly labelled synthetic demonstration case to explore the timeline.'}
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={240}>
                <AreaChart data={timelineChartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="ctEventFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#3B82F6" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#1E2D45" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    tickLine={false}
                    axisLine={{ stroke: '#1E2D45' }}
                  />
                  <YAxis
                    allowDecimals={false}
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #25344F',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#E2E8F0',
                    }}
                    labelStyle={{ color: '#94A3B8', marginBottom: 4 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="count"
                    name="Observations"
                    stroke="#60A5FA"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#ctEventFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
          {activeCase && timelineChartData.length > 0 && (
            <p className="text-[11px] text-slate-500 pt-2">
              Note: Nominal ordering buckets events with unspecified timezones alongside explicit timestamps; verify original strings in Timeline.
            </p>
          )}
        </div>

        <div className="lg:col-span-4 bg-[#111827] border border-[#1E2D45] rounded-lg p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="pb-4 border-b border-[#1E2D45]">
              <h2 className="text-sm font-semibold text-slate-100">Active Case Snapshot</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Current workspace focus
              </p>
            </div>
            {!activeCase ? (
              <p className="text-xs text-slate-400 leading-relaxed">
                No case selected. Create a new investigation case or load the synthetic demo case
                to unlock evidence upload, event extraction, correlation analysis, and PDF reports.
              </p>
            ) : (
              <div className="space-y-3">
                <div>
                  <p className="font-mono text-xs text-blue-400">{activeCase.caseId}</p>
                  <p className="text-sm font-semibold text-slate-100 mt-0.5">{activeCase.title}</p>
                  <p className="text-xs text-slate-400 mt-1 line-clamp-3">
                    {activeCase.description || 'No description provided.'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#1E2D45] text-xs">
                  <div>
                    <span className="text-slate-500">Status</span>
                    <p className="text-slate-200 font-medium capitalize mt-0.5">
                      {activeCase.status.replace('_', ' ')}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Incident Date</span>
                    <p className="text-slate-200 font-mono tabular-nums mt-0.5">
                      {activeCase.incidentDate || '—'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">High-Priority Flags</span>
                    <p
                      className={`font-mono tabular-nums font-medium mt-0.5 ${
                        highFlagsCount > 0 ? 'text-rose-400' : 'text-slate-200'
                      }`}
                    >
                      {highFlagsCount}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Data Origin</span>
                    <p className={`mt-0.5 font-medium ${activeCase.isDemo ? 'text-amber-400' : 'text-slate-200'}`}>
                      {activeCase.isDemo ? 'Synthetic Demo' : 'Investigator Case'}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {activeCase && (
            <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#1E2D45]">
              <button
                type="button"
                onClick={() => onSelectCase(activeCase.caseId, 'evidence')}
                className="px-3 py-2 text-xs font-medium text-slate-200 bg-[#151E31] hover:bg-[#1A253B] border border-[#25344F] rounded-md transition-colors whitespace-nowrap"
              >
                Manage Evidence
              </button>
              <button
                type="button"
                onClick={() => onSelectCase(activeCase.caseId, 'correlation')}
                className="px-3 py-2 text-xs font-medium text-slate-200 bg-[#151E31] hover:bg-[#1A253B] border border-[#25344F] rounded-md transition-colors whitespace-nowrap"
              >
                Inspect Flags
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Split: Latest Investigations + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#111827] border border-[#1E2D45] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#1E2D45] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Latest Investigations</h2>
            <span className="text-xs text-slate-400 tabular-nums">{cases.length} total</span>
          </div>
          {latestCases.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-300">No investigation cases stored yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Start by creating a case or loading the synthetic demonstration dataset.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0F172A] text-slate-400 border-b border-[#1E2D45]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Case ID</th>
                    <th className="py-2.5 px-4 font-medium">Title</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Files</th>
                    <th className="py-2.5 px-4 font-medium text-right">Events</th>
                    <th className="py-2.5 px-4 font-medium text-right">Flags</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2D45]">
                  {latestCases.map((c) => (
                    <tr
                      key={c.caseId}
                      onClick={() => onSelectCase(c.caseId, 'evidence')}
                      className="hover:bg-[#151E31] cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-blue-400 whitespace-nowrap">
                        {c.caseId}
                      </td>
                      <td className="py-3 px-4 text-slate-200 max-w-[260px] truncate">
                        {c.title}
                        {c.isDemo && (
                          <span className="ml-2 text-amber-400 text-[11px]">· Demo</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-300 capitalize whitespace-nowrap">
                        {c.status.replace('_', ' ')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                        {c.evidenceCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                        {c.eventCount}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums ${
                          c.pendingFlagCount > 0 ? 'text-amber-400' : 'text-slate-400'
                        }`}
                      >
                        {c.pendingFlagCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-[#111827] border border-[#1E2D45] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#1E2D45] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Recent Audit Activity</h2>
            <span className="text-xs text-slate-400 tabular-nums">{auditLogs.length} logged</span>
          </div>
          {recentActivity.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-xs text-slate-400">
                Actions such as case creation, uploads, hash checks, and reports appear here.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#1E2D45]">
              {recentActivity.map((log) => (
                <li key={log.logId} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-slate-200 truncate">
                      {log.summary}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                      {log.action}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                    {formatFirestoreTimestamp(log.createdAt)}
                    {log.caseId ? ` · ${log.caseId}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
