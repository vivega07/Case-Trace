import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Play, ShieldAlert } from 'lucide-react';
import {
  APP_LIMITS,
  type CaseRecord,
  type CorrelationFlag,
  type EventRecord,
  type FlagReviewStatus,
  type FlagType,
} from '../types/forensic';
import { executeAndPersistCorrelation, updateFlagReview } from '../lib/database';

interface CorrelationViewProps {
  activeCase: CaseRecord | null;
  events: EventRecord[];
  flags: CorrelationFlag[];
  onRefreshCaseData: () => Promise<void>;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const FLAG_TYPE_LABELS: Record<FlagType, string> = {
  POTENTIAL_INCONSISTENCY: 'Potential Inconsistency',
  DUPLICATE_RECORD: 'Duplicate Record',
  TIME_PROXIMITY: 'Time Proximity',
  CROSS_SOURCE_ASSOCIATION: 'Cross-Source Association',
  REPEATED_ENTITY: 'Repeated Entity',
  MISSING_DATA: 'Missing Data',
};

export function CorrelationView({
  activeCase,
  events,
  flags,
  onRefreshCaseData,
  onNotify,
}: CorrelationViewProps) {
  const [timeWindow, setTimeWindow] = useState(15);
  const [conflictWindow, setConflictWindow] = useState(5);
  const [running, setRunning] = useState(false);

  const [typeFilter, setTypeFilter] = useState<'all' | FlagType>('all');
  const [reviewFilter, setReviewFilter] = useState<'all' | FlagReviewStatus>('all');

  const [editingFlagId, setEditingFlagId] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [savingFlagId, setSavingFlagId] = useState<string | null>(null);

  const eventsById = useMemo(() => {
    const map = new Map<string, EventRecord>();
    for (const e of events) map.set(e.eventId, e);
    return map;
  }, [events]);

  const filteredFlags = useMemo(() => {
    return flags.filter((f) => {
      if (typeFilter !== 'all' && f.flagType !== typeFilter) return false;
      if (reviewFilter !== 'all' && f.reviewStatus !== reviewFilter) return false;
      return true;
    });
  }, [flags, typeFilter, reviewFilter]);

  if (!activeCase) {
    return (
      <div className="bg-[#111827] border border-[#1E2D45] rounded-lg p-10 text-center space-y-2">
        <p className="text-sm font-medium text-slate-200">No case selected</p>
        <p className="text-xs text-slate-400">
          Select or create a case to run deterministic evidence correlation analysis.
        </p>
      </div>
    );
  }

  const handleRunEngine = async () => {
    if (events.length === 0) {
      onNotify('Import at least one CSV event file before running correlation analysis.', 'warning');
      return;
    }
    setRunning(true);
    try {
      const result = await executeAndPersistCorrelation({
        caseRecord: activeCase,
        events,
        existingFlags: flags,
        timeWindowMinutes: timeWindow,
        conflictWindowMinutes: conflictWindow,
      });
      await onRefreshCaseData();
      onNotify(
        `Analysis complete: ${result.newFlagCount} new flag(s) recorded (${result.totalFlagCount} total).`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Correlation engine failed.', 'error');
    } finally {
      setRunning(false);
    }
  };

  const handleUpdateReview = async (flag: CorrelationFlag, status: FlagReviewStatus) => {
    setSavingFlagId(flag.flagId);
    try {
      await updateFlagReview({
        caseRecord: activeCase,
        flag,
        reviewStatus: status,
        reviewNote: editingFlagId === flag.flagId ? reviewNote : flag.reviewNote,
      });
      await onRefreshCaseData();
      setEditingFlagId(null);
      setReviewNote('');
      onNotify(`Flag ${flag.flagId} marked as ${status}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update flag status.', 'error');
    } finally {
      setSavingFlagId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">
            Evidence Correlation Engine
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            <span className="font-mono text-blue-400">{activeCase.caseId}</span> · Deterministic pattern checks across {events.length} recorded observation(s).
          </p>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="bg-[#111827] border border-[#1E2D45] rounded-lg p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1 max-w-lg">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Proximity Window (minutes)
            </label>
            <select
              value={timeWindow}
              onChange={(e) => setTimeWindow(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 focus:outline-none focus:border-blue-500"
            >
              <option value={5}>5 minutes</option>
              <option value={15}>15 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={60}>60 minutes</option>
              <option value={120}>120 minutes</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Conflict Check Window (minutes)
            </label>
            <select
              value={conflictWindow}
              onChange={(e) => setConflictWindow(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 focus:outline-none focus:border-blue-500"
            >
              <option value={2}>2 minutes</option>
              <option value={5}>5 minutes</option>
              <option value={10}>10 minutes</option>
              <option value={15}>15 minutes</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleRunEngine()}
          disabled={running || events.length === 0}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
          {running ? 'Running Engine…' : 'Run Correlation Analysis'}
        </button>
      </div>

      {/* Terminology disclaimer */}
      <div className="p-3.5 rounded-md bg-[#111827] border border-[#1E2D45] flex items-start gap-2.5 text-xs text-slate-300">
        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <p>
          Analytical flags highlight explainable patterns — including <span className="font-semibold text-amber-300">POTENTIAL INCONSISTENCY</span> alerts — for human investigator review. This system never claims proof of deception, never determines guilt or innocence, and never establishes alibis.
        </p>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'all' | FlagType)}
          className="px-3 py-2 text-xs bg-[#111827] border border-[#1E2D45] rounded-md text-slate-200 focus:outline-none focus:border-blue-500 max-w-xs"
        >
          <option value="all">All Flag Types ({flags.length})</option>
          {(Object.keys(FLAG_TYPE_LABELS) as FlagType[]).map((t) => (
            <option key={t} value={t}>
              {FLAG_TYPE_LABELS[t]} ({flags.filter((f) => f.flagType === t).length})
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1 p-1 bg-[#111827] border border-[#1E2D45] rounded-md">
          {(['all', 'pending', 'reviewed', 'dismissed'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setReviewFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                reviewFilter === st
                  ? 'bg-[#1E2D45] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {st.charAt(0).toUpperCase() + st.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {/* Flags List */}
      {filteredFlags.length === 0 ? (
        <div className="bg-[#111827] border border-[#1E2D45] rounded-lg p-10 text-center space-y-2">
          <p className="text-sm text-slate-200">
            {flags.length === 0 ? 'No correlation flags generated yet' : 'No flags match active filters'}
          </p>
          <p className="text-xs text-slate-500">
            {flags.length === 0
              ? 'Click "Run Correlation Analysis" above to inspect duplicates, proximity, missing data, and potential inconsistencies.'
              : 'Select a different type or review status filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredFlags.map((flag) => {
            const isEditing = editingFlagId === flag.flagId;
            return (
              <div
                key={flag.flagId}
                className="bg-[#111827] border border-[#1E2D45] rounded-lg p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span
                        className={`font-semibold ${
                          flag.severity === 'high'
                            ? 'text-rose-400'
                            : flag.severity === 'warning'
                            ? 'text-amber-400'
                            : 'text-blue-400'
                        }`}
                      >
                        {FLAG_TYPE_LABELS[flag.flagType]}
                      </span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="font-mono text-[11px] text-slate-400">{flag.flagId}</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="capitalize text-slate-300">
                        Review: {flag.reviewStatus}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-100">{flag.label}</h3>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {flag.reviewStatus !== 'reviewed' && (
                      <button
                        type="button"
                        disabled={savingFlagId === flag.flagId}
                        onClick={() => void handleUpdateReview(flag, 'reviewed')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 bg-emerald-950/40 hover:bg-emerald-950/70 border border-emerald-800/60 rounded transition-colors"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Mark Reviewed
                      </button>
                    )}
                    {flag.reviewStatus !== 'dismissed' && (
                      <button
                        type="button"
                        disabled={savingFlagId === flag.flagId}
                        onClick={() => void handleUpdateReview(flag, 'dismissed')}
                        className="px-2.5 py-1.5 text-[11px] font-medium text-slate-300 bg-[#151E31] hover:bg-[#1E2D45] border border-[#25344F] rounded transition-colors"
                      >
                        Dismiss
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (isEditing) {
                          setEditingFlagId(null);
                          setReviewNote('');
                        } else {
                          setEditingFlagId(flag.flagId);
                          setReviewNote(flag.reviewNote || '');
                        }
                      }}
                      className="px-2.5 py-1.5 text-[11px] font-medium text-blue-400 hover:text-blue-300 rounded"
                    >
                      {isEditing ? 'Close Note' : 'Add Note'}
                    </button>
                  </div>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">{flag.explanation}</p>

                <div className="pt-2 border-t border-[#1E2D45] space-y-2 text-[11px]">
                  <p className="text-slate-400">
                    <span className="text-slate-500">Supporting sources: </span>
                    {flag.supportingSources.join('  ·  ')}
                  </p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-slate-400">
                    <span className="text-slate-500">Related events:</span>
                    {flag.relatedEventIds.map((eid) => {
                      const ev = eventsById.get(eid);
                      return (
                        <span key={eid} className="font-mono text-slate-300">
                          {eid}
                          {ev ? ` (${ev.rawTimestamp || 'no ts'})` : ''}
                        </span>
                      );
                    })}
                  </div>
                  {flag.reviewNote && !isEditing && (
                    <p className="text-blue-300">
                      <AlertTriangle className="w-3 h-3 inline mr-1 -mt-0.5" />
                      Reviewer note: {flag.reviewNote}
                    </p>
                  )}
                </div>

                {isEditing && (
                  <div className="pt-2 space-y-2">
                    <textarea
                      value={reviewNote}
                      onChange={(e) => setReviewNote(e.target.value)}
                      maxLength={APP_LIMITS.REVIEW_NOTE_MAX}
                      rows={2}
                      placeholder="Document why this flag was confirmed, resolved (e.g. clock drift verified), or dismissed."
                      className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      disabled={savingFlagId === flag.flagId}
                      onClick={() => void handleUpdateReview(flag, 'reviewed')}
                      className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md transition-colors"
                    >
                      Save Note &amp; Mark Reviewed
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
