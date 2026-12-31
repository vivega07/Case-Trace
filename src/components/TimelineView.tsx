import { useMemo, useState } from 'react';
import { AlertCircle, Clock, MessageSquarePlus, Search, X } from 'lucide-react';
import {
  APP_LIMITS,
  type CaseRecord,
  type EventAnnotation,
  type EventRecord,
} from '../types/forensic';
import { formatFirestoreTimestamp, getTimezoneLabel } from '../lib/forensics';
import { addEventAnnotation } from '../lib/database';

interface TimelineViewProps {
  activeCase: CaseRecord | null;
  events: EventRecord[];
  annotations: EventAnnotation[];
  onRefreshCaseData: () => Promise<void>;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function TimelineView({
  activeCase,
  events,
  annotations,
  onRefreshCaseData,
  onNotify,
}: TimelineViewProps) {
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<EventRecord | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const [proposedCorrection, setProposedCorrection] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const uniqueSources = useMemo(() => {
    const s = new Set<string>();
    for (const e of events) {
      if (e.source.trim()) s.add(e.source.trim());
    }
    return Array.from(s).sort();
  }, [events]);

  const annotationsByEvent = useMemo(() => {
    const map = new Map<string, EventAnnotation[]>();
    for (const a of annotations) {
      const list = map.get(a.eventId) ?? [];
      list.push(a);
      map.set(a.eventId, list);
    }
    return map;
  }, [annotations]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromMs = dateFrom ? Date.parse(`${dateFrom}T00:00:00Z`) : null;
    const toMs = dateTo ? Date.parse(`${dateTo}T23:59:59Z`) : null;

    return events.filter((e) => {
      if (sourceFilter !== 'all' && e.source.trim() !== sourceFilter) return false;
      if (q) {
        const hay = `${e.eventDescription} ${e.entity} ${e.source} ${e.location} ${e.rawTimestamp}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (e.hasValidTimestamp && typeof e.parsedEpochMs === 'number') {
        if (fromMs !== null && !Number.isNaN(fromMs) && e.parsedEpochMs < fromMs) return false;
        if (toMs !== null && !Number.isNaN(toMs) && e.parsedEpochMs > toMs) return false;
      }
      return true;
    });
  }, [events, search, sourceFilter, dateFrom, dateTo]);

  const sortedValid = useMemo(
    () =>
      filtered
        .filter((e) => e.hasValidTimestamp && typeof e.parsedEpochMs === 'number')
        .sort((a, b) => (a.parsedEpochMs ?? 0) - (b.parsedEpochMs ?? 0)),
    [filtered]
  );

  const missingOrInvalid = useMemo(
    () => filtered.filter((e) => !e.hasValidTimestamp),
    [filtered]
  );

  if (!activeCase) {
    return (
      <div className="bg-[#111827] border border-[#1E2D45] rounded-lg p-10 text-center space-y-2">
        <p className="text-sm font-medium text-slate-200">No case selected</p>
        <p className="text-xs text-slate-400">Select or create a case to view its investigation timeline.</p>
      </div>
    );
  }

  const handleSaveAnnotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvent || !noteInput.trim()) return;
    setSavingNote(true);
    try {
      await addEventAnnotation({
        caseRecord: activeCase,
        eventId: selectedEvent.eventId,
        note: noteInput,
        proposedCorrection,
      });
      await onRefreshCaseData();
      setNoteInput('');
      setProposedCorrection('');
      onNotify('Added separate investigator annotation (raw event record remains unchanged).', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to add annotation.', 'error');
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">
            Investigation Timeline
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            <span className="font-mono text-blue-400">{activeCase.caseId}</span> · Each entry is a recorded source observation, not an established fact.
          </p>
        </div>
        <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap">
          {sortedValid.length} timestamped · {missingOrInvalid.length} unknown/missing
        </span>
      </div>

      {/* Filters */}
      <div className="bg-[#111827] border border-[#1E2D45] rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-5 relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search descriptions, entities, locations, timestamps…"
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>
        <div className="lg:col-span-3">
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 focus:outline-none focus:border-blue-500"
          >
            <option value="all">All Evidence Sources</option>
            {uniqueSources.map((src) => (
              <option key={src} value={src}>
                {src}
              </option>
            ))}
          </select>
        </div>
        <div className="lg:col-span-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Date from"
            className="w-full px-2.5 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 focus:outline-none focus:border-blue-500"
          />
        </div>
        <div className="lg:col-span-2">
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Date to"
            className="w-full px-2.5 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Chronological Observations */}
      <div className="bg-[#111827] border border-[#1E2D45] rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2D45] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Clock className="w-4 h-4 text-blue-400" />
            Chronological Observations (Original Timestamps Preserved)
          </h2>
          <span className="text-xs text-slate-400 tabular-nums">{sortedValid.length} events</span>
        </div>

        {sortedValid.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <p className="text-sm text-slate-300">No timestamped observations match the current filter</p>
            <p className="text-xs text-slate-500">
              Import a CSV evidence file or adjust the search/date range filters.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#1E2D45]">
            {sortedValid.map((ev) => {
              const evNotes = annotationsByEvent.get(ev.eventId) ?? [];
              return (
                <div
                  key={ev.eventId}
                  onClick={() => setSelectedEvent(ev)}
                  className="px-5 py-4 hover:bg-[#151E31] cursor-pointer transition-colors grid grid-cols-1 md:grid-cols-12 gap-3 items-start"
                >
                  <div className="md:col-span-3 space-y-0.5">
                    <p className="font-mono text-xs text-slate-100 tabular-nums">
                      {ev.rawTimestamp}
                    </p>
                    <p
                      className={`text-[11px] ${
                        ev.timezoneStatus === 'no_timezone'
                          ? 'text-amber-400'
                          : 'text-slate-500'
                      }`}
                    >
                      {getTimezoneLabel(ev.timezoneStatus)}
                    </p>
                  </div>
                  <div className="md:col-span-6 space-y-1">
                    <p className="text-sm text-slate-100">{ev.eventDescription || '(no description)'}</p>
                    <p className="text-xs text-slate-400">
                      <span>{ev.source || 'Unspecified source'}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="text-slate-300">{ev.entity || 'No entity'}</span>
                      {ev.location ? (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>{ev.location}</span>
                        </>
                      ) : null}
                      {evNotes.length > 0 && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-blue-400">{evNotes.length} note(s)</span>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="md:col-span-3 md:text-right space-y-0.5">
                    <p className="font-mono text-[11px] text-slate-400 truncate">
                      {ev.sourceFilename} : R{ev.sourceRowNumber}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">{ev.eventId}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Missing / Unparseable Timestamps Section */}
      {missingOrInvalid.length > 0 && (
        <div className="bg-[#111827] border border-amber-800/50 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-amber-800/40 bg-amber-950/20 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-amber-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-400" />
              Unknown or Missing Timestamps (Kept Separate From Chronology)
            </h2>
            <span className="text-xs text-amber-300 tabular-nums">{missingOrInvalid.length} record(s)</span>
          </div>
          <div className="divide-y divide-[#1E2D45]">
            {missingOrInvalid.map((ev) => (
              <div
                key={ev.eventId}
                onClick={() => setSelectedEvent(ev)}
                className="px-5 py-3.5 hover:bg-[#151E31] cursor-pointer transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="space-y-0.5">
                  <p className="text-sm text-slate-100">{ev.eventDescription || '(no description)'}</p>
                  <p className="text-xs text-slate-400">
                    <span>{ev.source || 'Unspecified source'}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{ev.entity || 'No entity'}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono text-amber-400">
                      Raw timestamp: {ev.rawTimestamp || '(empty)'}
                    </span>
                  </p>
                </div>
                <span className="font-mono text-[11px] text-slate-400 shrink-0">
                  {ev.sourceFilename} : R{ev.sourceRowNumber}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Source Record & Separate Annotation Drawer */}
      {selectedEvent && (
        <div className="fixed inset-0 z-50 bg-black/70 flex justify-end">
          <div className="w-full max-w-lg bg-[#111827] border-l border-[#25344F] h-full flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-[#1E2D45] flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">Source Observation Record</h2>
                <p className="font-mono text-[11px] text-blue-400 mt-0.5">{selectedEvent.eventId}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="text-slate-400 hover:text-slate-100 p-1"
                aria-label="Close inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <div className="space-y-3 text-xs">
                <p className="text-slate-400 font-medium">Immutable Raw Record</p>
                <dl className="divide-y divide-[#1E2D45] border border-[#1E2D45] rounded-md bg-[#0B1120]">
                  <div className="px-3.5 py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Source File</dt>
                    <dd className="text-slate-200 font-mono text-right">{selectedEvent.sourceFilename}</dd>
                  </div>
                  <div className="px-3.5 py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Row Number</dt>
                    <dd className="text-slate-200 font-mono tabular-nums">Row {selectedEvent.sourceRowNumber}</dd>
                  </div>
                  <div className="px-3.5 py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Recorded Source</dt>
                    <dd className="text-slate-200 text-right">{selectedEvent.source || '—'}</dd>
                  </div>
                  <div className="px-3.5 py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Raw Timestamp</dt>
                    <dd className="text-slate-200 font-mono text-right">{selectedEvent.rawTimestamp || '(empty)'}</dd>
                  </div>
                  <div className="px-3.5 py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Timezone Status</dt>
                    <dd className="text-amber-300 text-right">{getTimezoneLabel(selectedEvent.timezoneStatus)}</dd>
                  </div>
                  <div className="px-3.5 py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Entity</dt>
                    <dd className="text-slate-200 text-right">{selectedEvent.entity || '—'}</dd>
                  </div>
                  <div className="px-3.5 py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Location</dt>
                    <dd className="text-slate-200 text-right">{selectedEvent.location || '—'}</dd>
                  </div>
                  <div className="px-3.5 py-2.5 space-y-1">
                    <dt className="text-slate-500">Event Description</dt>
                    <dd className="text-slate-200 leading-relaxed">{selectedEvent.eventDescription || '—'}</dd>
                  </div>
                  <div className="px-3.5 py-2.5 space-y-1">
                    <dt className="text-slate-500">Record Dedup Hash (SHA-256)</dt>
                    <dd className="text-slate-400 font-mono text-[10px] break-all">{selectedEvent.recordHash}</dd>
                  </div>
                </dl>
              </div>

              {selectedEvent.importWarnings.length > 0 && (
                <div className="p-3 rounded-md bg-amber-950/30 border border-amber-800/50 text-xs text-amber-200 space-y-1">
                  <p className="font-medium">Import Warnings</p>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    {selectedEvent.importWarnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Separate Annotations */}
              <div className="space-y-3 pt-2 border-t border-[#1E2D45]">
                <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-2">
                  <MessageSquarePlus className="w-3.5 h-3.5 text-blue-400" />
                  Investigator Annotations (Separate From Raw Evidence)
                </h3>

                {(annotationsByEvent.get(selectedEvent.eventId) ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No investigator annotations attached yet. Interpretations are stored separately so the raw record stays intact.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {(annotationsByEvent.get(selectedEvent.eventId) ?? []).map((ann) => (
                      <div
                        key={ann.annotationId}
                        className="p-3 rounded-md bg-[#0B1120] border border-[#1E2D45] text-xs space-y-1"
                      >
                        <p className="text-slate-200 leading-relaxed">{ann.note}</p>
                        {ann.proposedCorrection && (
                          <p className="text-[11px] text-amber-300">
                            Proposed interpretation: {ann.proposedCorrection}
                          </p>
                        )}
                        <p className="text-[10px] text-slate-500">
                          {ann.createdByEmail} · {formatFirestoreTimestamp(ann.createdAt)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={(e) => void handleSaveAnnotation(e)} className="space-y-3 pt-2">
                  <textarea
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    maxLength={APP_LIMITS.ANNOTATION_NOTE_MAX}
                    rows={3}
                    required
                    placeholder="Add contextual note or verification finding…"
                    className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                  />
                  <input
                    type="text"
                    value={proposedCorrection}
                    onChange={(e) => setProposedCorrection(e.target.value)}
                    maxLength={500}
                    placeholder="Optional proposed timezone/interpretation (does not alter raw timestamp)"
                    className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={savingNote || !noteInput.trim()}
                    className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md transition-colors"
                  >
                    {savingNote ? 'Saving Annotation…' : 'Save Annotation'}
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
