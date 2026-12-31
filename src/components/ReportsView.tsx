import { useEffect, useState } from 'react';
import { FileDown, Save, ShieldAlert } from 'lucide-react';
import {
  APP_LIMITS,
  type CaseRecord,
  type CorrelationFlag,
  type EventAnnotation,
  type EventRecord,
  type EvidenceRecord,
} from '../types/forensic';
import { generateInvestigationPdfReport } from '../lib/reportGenerator';
import { recordAuditLog, updateCaseDetails } from '../lib/database';

interface ReportsViewProps {
  activeCase: CaseRecord | null;
  evidence: EvidenceRecord[];
  events: EventRecord[];
  annotations: EventAnnotation[];
  flags: CorrelationFlag[];
  userEmail: string;
  onRefreshCaseList: () => Promise<void>;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function ReportsView({
  activeCase,
  evidence,
  events,
  annotations,
  flags,
  userEmail,
  onRefreshCaseList,
  onNotify,
}: ReportsViewProps) {
  const [notesDraft, setNotesDraft] = useState(activeCase?.investigatorNotes || '');
  const [savingNotes, setSavingNotes] = useState(false);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    setNotesDraft(activeCase?.investigatorNotes || '');
  }, [activeCase?.caseId, activeCase?.investigatorNotes]);

  if (!activeCase) {
    return (
      <div className="bg-[#111827] border border-[#1E2D45] rounded-lg p-10 text-center space-y-2">
        <p className="text-sm font-medium text-slate-200">No case selected</p>
        <p className="text-xs text-slate-400">
          Select or create an investigation case to review and download a forensic PDF report.
        </p>
      </div>
    );
  }

  const handleSaveNotes = async () => {
    setSavingNotes(true);
    try {
      await updateCaseDetails(activeCase, {
        title: activeCase.title,
        description: activeCase.description,
        incidentDate: activeCase.incidentDate,
        status: activeCase.status,
        investigatorNotes: notesDraft,
      });
      await onRefreshCaseList();
      onNotify('Investigator notes saved to case record.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save notes.', 'error');
    } finally {
      setSavingNotes(false);
    }
  };

  const handleDownloadPdf = async () => {
    setGenerating(true);
    try {
      const filename = generateInvestigationPdfReport({
        caseRecord: { ...activeCase, investigatorNotes: notesDraft },
        evidence,
        events,
        annotations,
        flags,
        generatedByEmail: userEmail,
      });
      await recordAuditLog({
        caseId: activeCase.caseId,
        caseTitle: activeCase.title,
        action: 'REPORT_GENERATED',
        summary: `Generated PDF report ${filename}`,
        details: `Included ${evidence.length} evidence file(s), ${events.length} event(s), ${flags.length} flag(s), ${annotations.length} annotation(s)`,
        isDemo: activeCase.isDemo,
      });
      await onRefreshCaseList();
      onNotify(`Downloaded report: ${filename}`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to generate PDF report.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const verifiedCount = evidence.filter((e) => e.lastVerificationResult === 'matched').length;
  const mismatchCount = evidence.filter((e) => e.lastVerificationResult === 'mismatch').length;
  const pendingFlagCount = flags.filter((f) => f.reviewStatus === 'pending').length;
  const missingTsCount = events.filter((e) => !e.hasValidTimestamp).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">
            Investigation Reports
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            <span className="font-mono text-blue-400">{activeCase.caseId}</span> · Export a traceable PDF containing hashes, timeline, flags, notes, and disclaimers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleDownloadPdf()}
          disabled={generating}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <FileDown className="w-3.5 h-3.5" />
          {generating ? 'Generating PDF…' : 'Download PDF Report'}
        </button>
      </div>

      {/* Report Content Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-[#111827] border border-[#1E2D45] rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[#1E2D45]">
        <div className="p-4">
          <p className="text-xs text-slate-400">Evidence Inventory</p>
          <p className="text-xl font-semibold text-slate-100 font-mono tabular-nums mt-1">
            {evidence.length}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {verifiedCount} matched · {mismatchCount} mismatch
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-400">Timeline Observations</p>
          <p className="text-xl font-semibold text-slate-100 font-mono tabular-nums mt-1">
            {events.length}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {missingTsCount} missing/invalid timestamp
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-400">Correlation Flags</p>
          <p className="text-xl font-semibold text-slate-100 font-mono tabular-nums mt-1">
            {flags.length}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {pendingFlagCount} pending review
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-400">Separate Annotations</p>
          <p className="text-xl font-semibold text-slate-100 font-mono tabular-nums mt-1">
            {annotations.length}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Kept apart from raw rows</p>
        </div>
      </div>

      {/* Investigator Notes */}
      <div className="bg-[#111827] border border-[#1E2D45] rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-4 pb-3 border-b border-[#1E2D45]">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Investigator Notes</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Included in Section 5 of the exported PDF report. Stored separately from immutable source evidence.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveNotes()}
            disabled={savingNotes}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#151E31] hover:bg-[#1E2D45] border border-[#25344F] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            {savingNotes ? 'Saving…' : 'Save Notes'}
          </button>
        </div>

        <textarea
          value={notesDraft}
          onChange={(e) => setNotesDraft(e.target.value)}
          maxLength={APP_LIMITS.NOTES_MAX}
          rows={6}
          placeholder="Document investigative methodology, timezone assumptions requiring external verification, follow-up requests, and limitations."
          className="w-full px-3.5 py-2.5 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 leading-relaxed"
        />
      </div>

      {/* Sections Checklist + Limitations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 bg-[#111827] border border-[#1E2D45] rounded-lg p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100">Included PDF Report Sections</h2>
          <ul className="space-y-2 text-xs text-slate-300">
            <li>1. Case metadata, unique ID, status, and summary counts</li>
            <li>2. Evidence inventory table with full 64-character SHA-256 digests</li>
            <li>3. Chronological timeline preserving verbatim timestamps &amp; timezone status</li>
            <li>3b. Dedicated section for missing or unparseable timestamps</li>
            <li>4. Deterministic correlation flags with source row references &amp; review notes</li>
            <li>5. General investigator notes and event-level separate annotations</li>
            <li>6. Forensic limitations, methodology caveats, and prototype disclaimer</li>
          </ul>
        </div>

        <div className="lg:col-span-6 bg-[#111827] border border-[#1E2D45] rounded-lg p-5 space-y-3">
          <div className="flex items-center gap-2 text-amber-300">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <h2 className="text-sm font-semibold">Mandatory Limitations Included</h2>
          </div>
          <ul className="space-y-2 text-xs text-slate-400 leading-relaxed">
            <li>• CaseTrace is an investigation-support prototype, not a certified forensic evidence system.</li>
            <li>• Imported events are observations recorded by sources, not established facts.</li>
            <li>• Matching SHA-256 digests verify byte-level equality with the uploaded copy only.</li>
            <li>• Correlation flags never establish deception, guilt, innocence, or alibis.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
