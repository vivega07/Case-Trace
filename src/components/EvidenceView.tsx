import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  ShieldCheck,
  Table2,
  Upload,
  X,
} from 'lucide-react';
import {
  APP_LIMITS,
  type CaseRecord,
  type CsvPreviewResult,
  type EventRecord,
  type EvidenceRecord,
} from '../types/forensic';
import {
  detectSourceType,
  formatFileSize,
  formatFirestoreTimestamp,
  getTimezoneLabel,
  parseAndValidateCsv,
} from '../lib/forensics';
import {
  fetchStoredEvidenceBytes,
  importEventsFromCsvPreview,
  uploadEvidenceFile,
  verifyEvidenceIntegrity,
} from '../lib/database';

interface EvidenceViewProps {
  activeCase: CaseRecord | null;
  evidence: EvidenceRecord[];
  events: EventRecord[];
  onRefreshCaseData: () => Promise<void>;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function EvidenceView({
  activeCase,
  evidence,
  events,
  onRefreshCaseData,
  onNotify,
}: EvidenceViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const compareInputRef = useRef<HTMLInputElement | null>(null);

  const [sourceLabel, setSourceLabel] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [compareTarget, setCompareTarget] = useState<EvidenceRecord | null>(null);
  const [verificationReport, setVerificationReport] = useState<{
    filename: string;
    expectedSha256: string;
    computedSha256: string;
    serverSha256: string | null;
    matches: boolean;
    sourceChecked: 'stored_original' | 'local_comparison';
  } | null>(null);

  const [previewTarget, setPreviewTarget] = useState<EvidenceRecord | null>(null);
  const [csvPreview, setCsvPreview] = useState<CsvPreviewResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importingCsv, setImportingCsv] = useState(false);

  if (!activeCase) {
    return (
      <div className="bg-[#111827] border border-[#1E2D45] rounded-lg p-10 text-center space-y-2">
        <p className="text-sm font-medium text-slate-200">No case selected</p>
        <p className="text-xs text-slate-400">
          Select or create an investigation case first to upload evidence files and extract events.
        </p>
      </div>
    );
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setSelectedFile(file);
    if (file && !sourceLabel.trim()) {
      setSourceLabel(file.name.replace(/\.[^.]+$/, '').slice(0, 80));
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      onNotify('Select a CSV, PDF, or image file before uploading.', 'warning');
      return;
    }
    const sourceType = detectSourceType(selectedFile.name, selectedFile.type);
    if (!sourceType) {
      onNotify('Unsupported file type. Upload CSV, PDF, or image files only.', 'error');
      return;
    }
    if (selectedFile.size > APP_LIMITS.MAX_FILE_BYTES) {
      onNotify(
        `File exceeds the ${(APP_LIMITS.MAX_FILE_BYTES / (1024 * 1024)).toFixed(2)} MB persistent storage limit.`,
        'error'
      );
      return;
    }

    setUploading(true);
    try {
      const { evidence: uploaded, bytes } = await uploadEvidenceFile({
        caseRecord: activeCase,
        file: selectedFile,
        sourceType,
        sourceLabel: sourceLabel.trim() || selectedFile.name,
      });

      const isDuplicateHash = evidence.some((ev) => ev.sha256Hash === uploaded.sha256Hash);
      await onRefreshCaseData();

      if (isDuplicateHash) {
        onNotify(
          `Uploaded ${uploaded.filename}. Warning: its SHA-256 hash matches an existing file in this case.`,
          'warning'
        );
      } else {
        onNotify(`Uploaded ${uploaded.filename} with recorded SHA-256 digest.`, 'success');
      }

      setSelectedFile(null);
      setSourceLabel('');
      if (fileInputRef.current) fileInputRef.current.value = '';

      // Automatically open CSV preview so user can inspect and import rows right away
      if (sourceType === 'csv') {
        const text = new TextDecoder().decode(bytes);
        const existingHashes = new Set(events.map((ev) => ev.recordHash));
        const preview = await parseAndValidateCsv(text, existingHashes);
        setPreviewTarget(uploaded);
        setCsvPreview(preview);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Evidence upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleOpenCsvPreview = async (ev: EvidenceRecord) => {
    setLoadingPreview(true);
    setPreviewTarget(ev);
    setCsvPreview(null);
    try {
      const fetched = await fetchStoredEvidenceBytes(ev);
      const text = new TextDecoder().decode(fetched.bytes);
      const existingHashes = new Set(events.map((e) => e.recordHash));
      const preview = await parseAndValidateCsv(text, existingHashes);
      setCsvPreview(preview);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to read stored CSV file.', 'error');
      setPreviewTarget(null);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!previewTarget || !csvPreview) return;
    if (!csvPreview.validColumns) {
      onNotify(
        `Cannot import: missing required CSV column(s): ${csvPreview.missingColumns.join(', ')}.`,
        'error'
      );
      return;
    }
    setImportingCsv(true);
    try {
      const result = await importEventsFromCsvPreview({
        caseRecord: activeCase,
        evidence: previewTarget,
        rows: csvPreview.rows,
        skipCaseDuplicates: skipDuplicates,
      });
      await onRefreshCaseData();
      onNotify(
        `Imported ${result.importedCount} event(s) from ${previewTarget.filename}${
          result.skippedDuplicates > 0 ? ` (${result.skippedDuplicates} duplicate(s) skipped)` : ''
        }.`,
        'success'
      );
      setPreviewTarget(null);
      setCsvPreview(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'CSV import failed.', 'error');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleVerifyStored = async (ev: EvidenceRecord) => {
    setVerifyingId(ev.evidenceId);
    try {
      const res = await verifyEvidenceIntegrity(activeCase, ev, null);
      setVerificationReport({ filename: ev.filename, ...res });
      await onRefreshCaseData();
      onNotify(
        res.matches
          ? `SHA-256 hash matched for ${ev.filename}.`
          : `SHA-256 MISMATCH detected for ${ev.filename}.`,
        res.matches ? 'success' : 'error'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Integrity verification failed.', 'error');
    } finally {
      setVerifyingId(null);
    }
  };

  const handleCompareLocalFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = compareTarget;
    e.target.value = '';
    setCompareTarget(null);
    if (!file || !target) return;

    setVerifyingId(target.evidenceId);
    try {
      const res = await verifyEvidenceIntegrity(activeCase, target, file);
      setVerificationReport({ filename: `${target.filename} (vs. ${file.name})`, ...res });
      await onRefreshCaseData();
      onNotify(
        res.matches
          ? `Local file matches recorded SHA-256 for ${target.filename}.`
          : `Local file SHA-256 MISMATCH against ${target.filename}.`,
        res.matches ? 'success' : 'error'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Comparison failed.', 'error');
    } finally {
      setVerifyingId(null);
    }
  };

  const handleDownloadOriginal = async (ev: EvidenceRecord) => {
    try {
      const fetched = await fetchStoredEvidenceBytes(ev);
      const copy = new Uint8Array(fetched.bytes.byteLength);
      copy.set(fetched.bytes);
      const blob = new Blob([copy.buffer], { type: ev.mimeType || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = ev.filename;
      a.click();
      URL.revokeObjectURL(url);
      onNotify(`Downloaded original copy of ${ev.filename}.`, 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Download failed.', 'error');
    }
  };

  const handleDownloadSampleCsv = () => {
    const sample = [
      'source,event_description,timestamp,entity,location',
      'CCTV_A,Door opened,2026-12-20 20:15:00,Main Entrance,Main Entrance',
      'CCTV_B,Person observed,2026-12-20 20:20:00,Main Entrance,Main Entrance',
      'Witness,Vehicle observed,2026-12-20 20:25:00,Vehicle_01,North Gate',
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'CaseTrace_Template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderTypeIcon = (type: EvidenceRecord['sourceType']) => {
    if (type === 'csv') return <FileSpreadsheet className="w-4 h-4 text-blue-400 shrink-0" />;
    if (type === 'pdf') return <FileText className="w-4 h-4 text-amber-400 shrink-0" />;
    return <ImageIcon className="w-4 h-4 text-emerald-400 shrink-0" />;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">
            Evidence Management &amp; Event Extraction
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            <span className="font-mono text-blue-400">{activeCase.caseId}</span> · {activeCase.title}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadSampleCsv}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#151E31] hover:bg-[#1A253B] border border-[#25344F] rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Download CSV Template
        </button>
      </div>

      {/* Upload Form */}
      <form
        onSubmit={(e) => void handleUpload(e)}
        className="bg-[#111827] border border-[#1E2D45] rounded-lg p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#1E2D45]">
          <h2 className="text-sm font-semibold text-slate-100">Upload Original Evidence File</h2>
          <span className="text-[11px] text-slate-400">
            CSV, PDF, or Image · Max 1.85 MB · SHA-256 recorded at upload
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Evidence File *
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.pdf,image/*"
              onChange={handleFileChange}
              className="w-full text-xs text-slate-300 bg-[#0B1120] border border-[#25344F] rounded-md file:mr-3 file:py-2 file:px-3 file:border-0 file:text-xs file:font-medium file:bg-[#1A253B] file:text-slate-200 hover:file:bg-[#25344F]"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Source Label
            </label>
            <input
              type="text"
              value={sourceLabel}
              onChange={(e) => setSourceLabel(e.target.value)}
              maxLength={APP_LIMITS.SOURCE_LABEL_MAX}
              placeholder="e.g., CCTV_A, Badge_System, Witness_01"
              className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploading ? 'Hashing & Saving…' : 'Upload & Hash'}
            </button>
          </div>
        </div>

        <p className="text-[11px] text-slate-400">
          Structured CSV columns: <span className="font-mono text-slate-300">source, event_description, timestamp, entity</span> (optional <span className="font-mono text-slate-300">location</span>). Original files are stored immutably as chunked records in Cloud Firestore.
        </p>
      </form>

      {/* Integrity Verification Notice */}
      {verificationReport && (
        <div
          className={`p-4 rounded-lg border text-xs space-y-2 ${
            verificationReport.matches
              ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-100'
              : 'bg-rose-950/40 border-rose-800/70 text-rose-100'
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-2 font-semibold">
              {verificationReport.matches ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              )}
              <span>
                {verificationReport.matches
                  ? `Integrity Digest Matched — ${verificationReport.filename}`
                  : `Integrity Digest MISMATCH — ${verificationReport.filename}`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setVerificationReport(null)}
              className="text-slate-300 hover:text-white"
              aria-label="Dismiss report"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-1 font-mono text-[11px] break-all">
            <p><span className="text-slate-400">Recorded SHA-256: </span>{verificationReport.expectedSha256}</p>
            <p><span className="text-slate-400">Client Recalculated: </span>{verificationReport.computedSha256}</p>
            {verificationReport.serverSha256 && (
              <p><span className="text-slate-400">Server Verified: </span>{verificationReport.serverSha256}</p>
            )}
          </div>
          <p className="text-[11px] text-slate-300">
            Important: A matching SHA-256 hash confirms byte-level equality with the recorded upload digest only. It does NOT prove the original evidence was authentic, unaltered prior to upload, or lawfully collected.
          </p>
        </div>
      )}

      {/* Hidden local file compare input */}
      <input
        ref={compareInputRef}
        type="file"
        onChange={(e) => void handleCompareLocalFile(e)}
        className="hidden"
      />

      {/* Evidence Inventory Table */}
      <div className="bg-[#111827] border border-[#1E2D45] rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2D45] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Evidence Inventory</h2>
          <span className="text-xs text-slate-400 tabular-nums">{evidence.length} file(s)</span>
        </div>

        {evidence.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <p className="text-sm text-slate-300">No evidence files uploaded to this case</p>
            <p className="text-xs text-slate-500">
              Upload a CSV event log, PDF document, or image above to record its SHA-256 digest and metadata.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0F172A] text-slate-400 border-b border-[#1E2D45]">
                <tr>
                  <th className="py-3 px-4 font-medium">File</th>
                  <th className="py-3 px-4 font-medium">Source</th>
                  <th className="py-3 px-4 font-medium text-right">Size</th>
                  <th className="py-3 px-4 font-medium">SHA-256 Digest</th>
                  <th className="py-3 px-4 font-medium">Verification</th>
                  <th className="py-3 px-4 font-medium text-right">Rows</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2D45]">
                {evidence.map((ev) => (
                  <tr key={ev.evidenceId} className="hover:bg-[#151E31] transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        {renderTypeIcon(ev.sourceType)}
                        <div className="min-w-0">
                          <p className="text-slate-100 font-medium truncate max-w-[200px]">
                            {ev.filename}
                          </p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {ev.sourceType.toUpperCase()} · {formatFirestoreTimestamp(ev.uploadedAt)}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap">{ev.sourceLabel}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {formatFileSize(ev.fileSizeBytes)}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                      <span title={ev.sha256Hash}>
                        {ev.sha256Hash.slice(0, 14)}…{ev.sha256Hash.slice(-8)}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {ev.lastVerificationResult === 'matched' ? (
                        <span className="text-emerald-400 font-medium">Matched</span>
                      ) : ev.lastVerificationResult === 'mismatch' ? (
                        <span className="text-rose-400 font-medium">Mismatch</span>
                      ) : (
                        <span className="text-slate-500">Unverified</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {ev.sourceType === 'csv' ? ev.importedRowCount : '—'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {ev.sourceType === 'csv' && (
                          <button
                            type="button"
                            onClick={() => void handleOpenCsvPreview(ev)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-300 bg-blue-950/40 hover:bg-blue-950/70 border border-blue-800/50 rounded transition-colors"
                          >
                            <Table2 className="w-3 h-3" />
                            Extract CSV
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleVerifyStored(ev)}
                          disabled={verifyingId === ev.evidenceId}
                          title="Recalculate SHA-256 on stored original bytes (client + server)"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-[#151E31] hover:bg-[#1E2D45] border border-[#25344F] rounded transition-colors disabled:opacity-50"
                        >
                          <ShieldCheck className="w-3 h-3 text-emerald-400" />
                          {verifyingId === ev.evidenceId ? 'Checking…' : 'Verify Hash'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCompareTarget(ev);
                            compareInputRef.current?.click();
                          }}
                          title="Compare a local file against this recorded SHA-256 hash"
                          className="px-2 py-1 text-[11px] font-medium text-slate-300 hover:text-slate-100 rounded hover:bg-[#1E2D45] transition-colors"
                        >
                          Compare
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownloadOriginal(ev)}
                          title="Download original file"
                          className="p-1.5 text-slate-400 hover:text-slate-100 rounded hover:bg-[#1E2D45] transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Persistent disclaimer */}
      <p className="text-xs text-slate-400 border-t border-[#1E2D45] pt-4">
        Forensic integrity note: Matching SHA-256 hashes verify that stored bytes remain identical to the bytes recorded at upload. They do not prove the source file was authentic, accurate, or lawfully acquired prior to ingestion.
      </p>

      {/* CSV Preview & Import Modal */}
      {previewTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-5xl max-h-[90vh] bg-[#111827] border border-[#25344F] rounded-lg flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-[#1E2D45] flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  CSV Event Extraction Preview — {previewTarget.filename}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Required columns: <span className="font-mono">source, event_description, timestamp, entity</span> · Raw timestamps preserved verbatim
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPreviewTarget(null);
                  setCsvPreview(null);
                }}
                className="text-slate-400 hover:text-slate-100 p-1"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {loadingPreview || !csvPreview ? (
                <p className="text-xs text-slate-400 py-8 text-center">Parsing CSV records…</p>
              ) : (
                <>
                  {!csvPreview.validColumns && (
                    <div className="p-3.5 rounded-md bg-rose-950/50 border border-rose-800/70 text-xs text-rose-200 space-y-1">
                      <p className="font-semibold">Column Validation Failed</p>
                      <p>
                        Missing required column(s):{' '}
                        <span className="font-mono">{csvPreview.missingColumns.join(', ')}</span>
                      </p>
                      <p>
                        Detected columns:{' '}
                        <span className="font-mono">
                          {csvPreview.detectedColumns.join(', ') || '(none)'}
                        </span>
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-300 bg-[#0F172A] border border-[#1E2D45] rounded-md px-4 py-2.5 tabular-nums">
                    <span>Total rows: <strong className="font-mono text-slate-100">{csvPreview.totalRows}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Clean: <strong className="font-mono text-emerald-400">{csvPreview.cleanRowCount}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Warnings: <strong className="font-mono text-amber-400">{csvPreview.warningRowCount}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Missing/invalid timestamps: <strong className="font-mono text-amber-400">{csvPreview.missingTimestampCount}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Duplicates: <strong className="font-mono text-slate-200">{csvPreview.duplicateRowCount}</strong></span>
                  </div>

                  <div className="overflow-x-auto border border-[#1E2D45] rounded-md">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#0F172A] text-slate-400 border-b border-[#1E2D45]">
                        <tr>
                          <th className="py-2 px-3 font-medium">Row</th>
                          <th className="py-2 px-3 font-medium">Source</th>
                          <th className="py-2 px-3 font-medium">Description</th>
                          <th className="py-2 px-3 font-medium">Raw Timestamp</th>
                          <th className="py-2 px-3 font-medium">Entity</th>
                          <th className="py-2 px-3 font-medium">Validation Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E2D45]">
                        {csvPreview.rows.map((row) => (
                          <tr
                            key={row.rowNumber}
                            className={
                              row.errors.length > 0
                                ? 'bg-rose-950/20'
                                : row.warnings.length > 0
                                ? 'bg-amber-950/15'
                                : ''
                            }
                          >
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-400">
                              R{row.rowNumber}
                            </td>
                            <td className="py-2 px-3 text-slate-200 whitespace-nowrap">
                              {row.source || <span className="text-amber-400">(missing)</span>}
                            </td>
                            <td className="py-2 px-3 text-slate-300 max-w-[240px]">
                              {row.eventDescription || <span className="text-amber-400">(missing)</span>}
                            </td>
                            <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                              <span className={row.hasValidTimestamp ? 'text-slate-200' : 'text-amber-400'}>
                                {row.rawTimestamp || '(empty)'}
                              </span>
                              <p className="text-[10px] text-slate-500 font-sans">
                                {getTimezoneLabel(row.timezoneStatus)}
                              </p>
                            </td>
                            <td className="py-2 px-3 text-slate-200 whitespace-nowrap">
                              {row.entity || <span className="text-amber-400">(missing)</span>}
                            </td>
                            <td className="py-2 px-3 text-[11px] max-w-[260px]">
                              {row.errors.length === 0 && row.warnings.length === 0 ? (
                                <span className="text-emerald-400">Valid</span>
                              ) : (
                                <div className="space-y-0.5">
                                  {row.errors.map((err, i) => (
                                    <p key={`e-${i}`} className="text-rose-300">{err}</p>
                                  ))}
                                  {row.warnings.map((w, i) => (
                                    <p key={`w-${i}`} className="text-amber-300">{w}</p>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            <div className="px-5 py-4 border-t border-[#1E2D45] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                  className="rounded border-[#25344F] bg-[#0B1120] text-blue-500"
                />
                Skip rows that already match an imported event in this case (prevents accidental re-import)
              </label>

              <div className="flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewTarget(null);
                    setCsvPreview(null);
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-slate-100 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!csvPreview?.validColumns || importingCsv || csvPreview.totalRows === 0}
                  onClick={() => void handleConfirmImport()}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md transition-colors"
                >
                  {importingCsv ? 'Importing…' : 'Import All Preserved Rows'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
