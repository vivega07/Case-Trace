import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  APP_LIMITS,
  type AuditAction,
  type AuditLogEntry,
  type CaseRecord,
  type CaseStatus,
  type CorrelationFlag,
  type EventAnnotation,
  type EventRecord,
  type EvidenceChunkRecord,
  type EvidenceRecord,
  type EvidenceSourceType,
  type FlagReviewStatus,
  type ParsedCsvRowPreview,
} from '../types/forensic';
import { runCorrelationEngine } from './correlation';
import { DEMO_CASE_ID, DEMO_CASE_META, DEMO_CSV_FILES } from './demoData';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  arrayBufferToBase64,
  base64ToUint8Array,
  generateCaseId,
  generateId,
  parseAndValidateCsv,
  sha256HexFromBytes,
  splitBase64IntoChunks,
} from './forensics';

function requireUid(): { uid: string; email: string } {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to perform this action.');
  return { uid: user.uid, email: user.email || '' };
}

// ─── Audit Log (Strictly Append-Only) ─────────────────────────────
export async function recordAuditLog(params: {
  caseId: string;
  caseTitle: string;
  action: AuditAction;
  summary: string;
  details?: string;
  isDemo?: boolean;
}): Promise<void> {
  const { uid, email } = requireUid();
  const logId = generateId('LOG');
  const path = `auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      logId,
      ownerId: uid,
      caseId: params.caseId.slice(0, 64),
      caseTitle: params.caseTitle.slice(0, 140),
      action: params.action,
      summary: params.summary.slice(0, 500),
      details: (params.details || '').slice(0, 1000),
      actorEmail: email.slice(0, 200),
      isDemo: Boolean(params.isDemo),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listAuditLogs(max = 150): Promise<AuditLogEntry[]> {
  const { uid } = requireUid();
  const path = 'auditLogs';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(max)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AuditLogEntry);
  } catch (err) {
    // Fallback if composite index is still building: client-side sort
    try {
      const qFallback = query(collection(db, path), where('ownerId', '==', uid), limit(max));
      const snap = await getDocs(qFallback);
      return snap.docs
        .map((d) => d.data() as AuditLogEntry)
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, path);
    }
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ─── Cases ────────────────────────────────────────────────────────
export async function listCases(): Promise<CaseRecord[]> {
  const { uid } = requireUid();
  const path = 'cases';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as CaseRecord)
      .sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createCase(input: {
  title: string;
  description: string;
  incidentDate: string;
  status: CaseStatus;
  investigatorNotes?: string;
}): Promise<CaseRecord> {
  const { uid } = requireUid();
  const caseId = generateCaseId();
  const path = `cases/${caseId}`;
  const docData = {
    caseId,
    ownerId: uid,
    title: input.title.trim().slice(0, APP_LIMITS.CASE_TITLE_MAX),
    description: input.description.trim().slice(0, APP_LIMITS.CASE_DESC_MAX),
    incidentDate: input.incidentDate.trim().slice(0, 32),
    status: input.status,
    investigatorNotes: (input.investigatorNotes || '').trim().slice(0, APP_LIMITS.NOTES_MAX),
    isDemo: false,
    evidenceCount: 0,
    eventCount: 0,
    pendingFlagCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'cases', caseId), docData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  await recordAuditLog({
    caseId,
    caseTitle: docData.title,
    action: 'CASE_CREATED',
    summary: `Created investigation case ${caseId}`,
    details: `Status: ${docData.status} · Incident date: ${docData.incidentDate || 'not specified'}`,
  });

  return { ...docData, createdAt: null, updatedAt: null };
}

export async function updateCaseDetails(
  caseRecord: CaseRecord,
  updates: {
    title: string;
    description: string;
    incidentDate: string;
    status: CaseStatus;
    investigatorNotes: string;
  }
): Promise<void> {
  const path = `cases/${caseRecord.caseId}`;
  const action: AuditAction =
    updates.status === 'archived' && caseRecord.status !== 'archived'
      ? 'CASE_ARCHIVED'
      : 'CASE_UPDATED';
  try {
    await updateDoc(doc(db, 'cases', caseRecord.caseId), {
      title: updates.title.trim().slice(0, APP_LIMITS.CASE_TITLE_MAX),
      description: updates.description.trim().slice(0, APP_LIMITS.CASE_DESC_MAX),
      incidentDate: updates.incidentDate.trim().slice(0, 32),
      status: updates.status,
      investigatorNotes: updates.investigatorNotes.trim().slice(0, APP_LIMITS.NOTES_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  await recordAuditLog({
    caseId: caseRecord.caseId,
    caseTitle: updates.title.trim(),
    action,
    summary:
      action === 'CASE_ARCHIVED'
        ? `Archived case ${caseRecord.caseId}`
        : `Updated case details / notes for ${caseRecord.caseId}`,
    details: `Status: ${updates.status}`,
    isDemo: caseRecord.isDemo,
  });
}

async function syncCaseCounters(caseId: string): Promise<void> {
  const { uid } = requireUid();
  const path = `cases/${caseId}`;
  try {
    const [evSnap, evtSnap, flagSnap] = await Promise.all([
      getDocs(query(collection(db, `cases/${caseId}/evidence`), where('ownerId', '==', uid), limit(500))),
      getDocs(query(collection(db, `cases/${caseId}/events`), where('ownerId', '==', uid), limit(2000))),
      getDocs(query(collection(db, `cases/${caseId}/flags`), where('ownerId', '==', uid), limit(1000))),
    ]);
    const pendingFlagCount = flagSnap.docs.filter(
      (d) => (d.data() as CorrelationFlag).reviewStatus === 'pending'
    ).length;

    await updateDoc(doc(db, 'cases', caseId), {
      evidenceCount: evSnap.size,
      eventCount: evtSnap.size,
      pendingFlagCount,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ─── Evidence Files & Chunks ──────────────────────────────────────
export async function listEvidenceForCase(caseId: string): Promise<EvidenceRecord[]> {
  const { uid } = requireUid();
  const path = `cases/${caseId}/evidence`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as EvidenceRecord)
      .sort((a, b) => (b.uploadedAt?.toMillis?.() ?? 0) - (a.uploadedAt?.toMillis?.() ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function uploadEvidenceFile(params: {
  caseRecord: CaseRecord;
  file: File;
  sourceType: EvidenceSourceType;
  sourceLabel: string;
}): Promise<{ evidence: EvidenceRecord; bytes: ArrayBuffer }> {
  const { uid, email } = requireUid();
  const { caseRecord, file, sourceType, sourceLabel } = params;

  if (file.size > APP_LIMITS.MAX_FILE_BYTES) {
    throw new Error(
      `File exceeds the ${(APP_LIMITS.MAX_FILE_BYTES / (1024 * 1024)).toFixed(2)} MB persistent storage limit.`
    );
  }

  const buffer = await file.arrayBuffer();
  const sha256Hash = await sha256HexFromBytes(buffer);
  const base64 = arrayBufferToBase64(buffer);
  const chunks = splitBase64IntoChunks(base64);

  if (chunks.length > APP_LIMITS.MAX_CHUNKS) {
    throw new Error('Encoded file exceeds maximum chunk limit (6 chunks).');
  }

  const evidenceId = generateId('EV');
  const evidencePath = `cases/${caseRecord.caseId}/evidence/${evidenceId}`;
  const evidenceData = {
    evidenceId,
    ownerId: uid,
    caseId: caseRecord.caseId,
    filename: file.name.slice(0, 255),
    mimeType: (file.type || (sourceType === 'csv' ? 'text/csv' : sourceType === 'pdf' ? 'application/pdf' : 'application/octet-stream')).slice(0, 100),
    sourceType,
    sourceLabel: sourceLabel.trim().slice(0, APP_LIMITS.SOURCE_LABEL_MAX) || file.name.slice(0, 120),
    fileSizeBytes: file.size,
    sha256Hash,
    chunkCount: chunks.length,
    storageMode: 'firestore_chunks' as const,
    lastVerificationResult: 'unverified' as const,
    importedRowCount: 0,
    importErrorCount: 0,
    isDemo: caseRecord.isDemo,
    uploadedByEmail: email.slice(0, 200),
    uploadedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'cases', caseRecord.caseId, 'evidence', evidenceId), evidenceData);
    chunks.forEach((chunkStr, idx) => {
      const chunkId = `chunk-${idx}`;
      batch.set(
        doc(db, 'cases', caseRecord.caseId, 'evidence', evidenceId, 'chunks', chunkId),
        {
          ownerId: uid,
          caseId: caseRecord.caseId,
          evidenceId,
          index: idx,
          dataBase64: chunkStr,
          isDemo: caseRecord.isDemo,
          createdAt: serverTimestamp(),
        }
      );
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, evidencePath);
  }

  await syncCaseCounters(caseRecord.caseId);
  await recordAuditLog({
    caseId: caseRecord.caseId,
    caseTitle: caseRecord.title,
    action: 'EVIDENCE_UPLOADED',
    summary: `Uploaded ${sourceType.toUpperCase()} evidence: ${evidenceData.filename}`,
    details: `Source: ${evidenceData.sourceLabel} · Size: ${file.size} B · SHA-256: ${sha256Hash}`,
    isDemo: caseRecord.isDemo,
  });

  return { evidence: { ...evidenceData, uploadedAt: null }, bytes: buffer };
}

export async function fetchStoredEvidenceBytes(
  evidence: EvidenceRecord
): Promise<{ bytes: Uint8Array; base64: string }> {
  const { uid } = requireUid();
  const path = `cases/${evidence.caseId}/evidence/${evidence.evidenceId}/chunks`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(APP_LIMITS.MAX_CHUNKS));
    const snap = await getDocs(q);
    const chunks = snap.docs
      .map((d) => d.data() as EvidenceChunkRecord)
      .sort((a, b) => a.index - b.index);
    const base64 = chunks.map((c) => c.dataBase64).join('');
    if (!base64) {
      throw new Error('Stored original file bytes were not found.');
    }
    return { bytes: base64ToUint8Array(base64), base64 };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function verifyEvidenceIntegrity(
  caseRecord: CaseRecord,
  evidence: EvidenceRecord,
  localFileToCompare?: File | null
): Promise<{
  computedSha256: string;
  serverSha256: string | null;
  expectedSha256: string;
  matches: boolean;
  sourceChecked: 'stored_original' | 'local_comparison';
}> {
  let computedSha256 = '';
  let base64Payload = '';
  let sourceChecked: 'stored_original' | 'local_comparison' = 'stored_original';

  if (localFileToCompare) {
    sourceChecked = 'local_comparison';
    const buf = await localFileToCompare.arrayBuffer();
    computedSha256 = await sha256HexFromBytes(buf);
    base64Payload = arrayBufferToBase64(buf);
  } else {
    const fetched = await fetchStoredEvidenceBytes(evidence);
    computedSha256 = await sha256HexFromBytes(fetched.bytes);
    base64Payload = fetched.base64;
  }

  // Also cross-verify on the Node.js backend via /api/verify-hash (best-effort)
  let serverSha256: string | null = null;
  let serverMatches = computedSha256 === evidence.sha256Hash;
  try {
    const resp = await fetch('/api/verify-hash', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dataBase64: base64Payload,
        expectedSha256: evidence.sha256Hash,
        filename: evidence.filename,
      }),
    });
    if (resp.ok) {
      const json = (await resp.json()) as { serverSha256: string; matches: boolean };
      serverSha256 = json.serverSha256;
      serverMatches = json.matches && computedSha256 === evidence.sha256Hash;
    }
  } catch {
    // Client-side Web Crypto SHA-256 remains valid if server check is unavailable
  }

  const matches = serverMatches;
  const resultState = matches ? 'matched' : 'mismatch';

  // Only update stored verification state when verifying the stored copy (or always record audit log)
  const path = `cases/${caseRecord.caseId}/evidence/${evidence.evidenceId}`;
  try {
    await updateDoc(doc(db, 'cases', caseRecord.caseId, 'evidence', evidence.evidenceId), {
      lastVerificationResult: resultState,
      lastVerifiedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  await recordAuditLog({
    caseId: caseRecord.caseId,
    caseTitle: caseRecord.title,
    action: matches ? 'HASH_VERIFIED' : 'HASH_MISMATCH',
    summary: matches
      ? `SHA-256 matched for ${evidence.filename}`
      : `SHA-256 MISMATCH detected for ${evidence.filename}`,
    details: `Mode: ${sourceChecked} · Expected: ${evidence.sha256Hash} · Computed: ${computedSha256}${
      serverSha256 ? ` · Server: ${serverSha256}` : ''
    }`,
    isDemo: caseRecord.isDemo,
  });

  return {
    computedSha256,
    serverSha256,
    expectedSha256: evidence.sha256Hash,
    matches,
    sourceChecked,
  };
}

// ─── Events & Annotations ─────────────────────────────────────────
export async function listEventsForCase(caseId: string): Promise<EventRecord[]> {
  const { uid } = requireUid();
  const path = `cases/${caseId}/events`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(1500));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as EventRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function importEventsFromCsvPreview(params: {
  caseRecord: CaseRecord;
  evidence: EvidenceRecord;
  rows: ParsedCsvRowPreview[];
  skipCaseDuplicates: boolean;
}): Promise<{ importedCount: number; skippedDuplicates: number; warningCount: number }> {
  const { uid } = requireUid();
  const { caseRecord, evidence, rows, skipCaseDuplicates } = params;

  const toImport = skipCaseDuplicates ? rows.filter((r) => !r.isDuplicateInCase) : rows;
  const skippedDuplicates = rows.length - toImport.length;
  const warningCount = toImport.filter((r) => r.errors.length > 0 || r.warnings.length > 0).length;

  // Write in batches of 400 to stay under Firestore 500-op batch limit
  const batchSize = 400;
  for (let i = 0; i < toImport.length; i += batchSize) {
    const slice = toImport.slice(i, i + batchSize);
    const batch = writeBatch(db);
    for (const row of slice) {
      const eventId = generateId('EVT');
      batch.set(doc(db, 'cases', caseRecord.caseId, 'events', eventId), {
        eventId,
        ownerId: uid,
        caseId: caseRecord.caseId,
        evidenceId: evidence.evidenceId,
        sourceFilename: evidence.filename.slice(0, 255),
        sourceRowNumber: row.rowNumber,
        source: row.source.slice(0, APP_LIMITS.SOURCE_LABEL_MAX),
        eventDescription: row.eventDescription.slice(0, APP_LIMITS.EVENT_DESC_MAX),
        rawTimestamp: row.rawTimestamp.slice(0, APP_LIMITS.RAW_TS_MAX),
        parsedEpochMs: row.parsedEpochMs,
        hasValidTimestamp: row.hasValidTimestamp,
        timezoneStatus: row.timezoneStatus,
        entity: row.entity.slice(0, APP_LIMITS.ENTITY_MAX),
        location: row.location.slice(0, APP_LIMITS.LOCATION_MAX),
        recordHash: row.recordHash,
        importWarnings: [...row.errors, ...row.warnings].slice(0, 5).map((s) => s.slice(0, 200)),
        isDemo: caseRecord.isDemo,
        createdAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `cases/${caseRecord.caseId}/events`);
    }
  }

  try {
    await updateDoc(doc(db, 'cases', caseRecord.caseId, 'evidence', evidence.evidenceId), {
      importedRowCount: evidence.importedRowCount + toImport.length,
      importErrorCount: evidence.importErrorCount + toImport.filter((r) => r.errors.length > 0).length,
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `cases/${caseRecord.caseId}/evidence/${evidence.evidenceId}`
    );
  }

  await syncCaseCounters(caseRecord.caseId);
  await recordAuditLog({
    caseId: caseRecord.caseId,
    caseTitle: caseRecord.title,
    action: 'EVENTS_IMPORTED',
    summary: `Imported ${toImport.length} event(s) from ${evidence.filename}`,
    details: `Skipped duplicates: ${skippedDuplicates} · Rows with warnings/errors preserved: ${warningCount}`,
    isDemo: caseRecord.isDemo,
  });

  return { importedCount: toImport.length, skippedDuplicates, warningCount };
}

export async function listAnnotationsForCase(caseId: string): Promise<EventAnnotation[]> {
  const { uid } = requireUid();
  const path = `cases/${caseId}/annotations`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(500));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as EventAnnotation)
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function addEventAnnotation(params: {
  caseRecord: CaseRecord;
  eventId: string;
  note: string;
  proposedCorrection: string;
}): Promise<void> {
  const { uid, email } = requireUid();
  const annotationId = generateId('ANN');
  const path = `cases/${params.caseRecord.caseId}/annotations/${annotationId}`;
  try {
    await setDoc(doc(db, 'cases', params.caseRecord.caseId, 'annotations', annotationId), {
      annotationId,
      ownerId: uid,
      caseId: params.caseRecord.caseId,
      eventId: params.eventId,
      note: params.note.trim().slice(0, APP_LIMITS.ANNOTATION_NOTE_MAX),
      proposedCorrection: params.proposedCorrection.trim().slice(0, 500),
      createdByEmail: email.slice(0, 200),
      isDemo: params.caseRecord.isDemo,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  await recordAuditLog({
    caseId: params.caseRecord.caseId,
    caseTitle: params.caseRecord.title,
    action: 'ANNOTATION_ADDED',
    summary: `Added investigator annotation on event ${params.eventId}`,
    details: params.note.trim().slice(0, 200),
    isDemo: params.caseRecord.isDemo,
  });
}

// ─── Correlation Flags ────────────────────────────────────────────
export async function listFlagsForCase(caseId: string): Promise<CorrelationFlag[]> {
  const { uid } = requireUid();
  const path = `cases/${caseId}/flags`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(1000));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as CorrelationFlag)
      .sort((a, b) => {
        const order = { high: 0, warning: 1, info: 2 };
        return order[a.severity] - order[b.severity];
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function executeAndPersistCorrelation(params: {
  caseRecord: CaseRecord;
  events: EventRecord[];
  existingFlags: CorrelationFlag[];
  timeWindowMinutes: number;
  conflictWindowMinutes: number;
}): Promise<{ newFlagCount: number; totalFlagCount: number }> {
  const { uid } = requireUid();
  const { caseRecord, events, existingFlags, timeWindowMinutes, conflictWindowMinutes } = params;

  const candidates = await runCorrelationEngine(events, {
    timeWindowMinutes,
    conflictWindowMinutes,
  });
  const existingFingerprints = new Set(existingFlags.map((f) => f.fingerprint));
  const novel = candidates.filter((c) => !existingFingerprints.has(c.fingerprint));

  const batchSize = 400;
  for (let i = 0; i < novel.length; i += batchSize) {
    const slice = novel.slice(i, i + batchSize);
    const batch = writeBatch(db);
    for (const c of slice) {
      const flagId = generateId('FLG');
      batch.set(doc(db, 'cases', caseRecord.caseId, 'flags', flagId), {
        flagId,
        ownerId: uid,
        caseId: caseRecord.caseId,
        flagType: c.flagType,
        severity: c.severity,
        label: c.label,
        explanation: c.explanation,
        relatedEventIds: c.relatedEventIds,
        supportingSources: c.supportingSources,
        reviewStatus: 'pending',
        reviewNote: '',
        fingerprint: c.fingerprint,
        isDemo: caseRecord.isDemo,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `cases/${caseRecord.caseId}/flags`);
    }
  }

  await syncCaseCounters(caseRecord.caseId);
  await recordAuditLog({
    caseId: caseRecord.caseId,
    caseTitle: caseRecord.title,
    action: 'ANALYSIS_EXECUTED',
    summary: `Executed correlation engine on ${events.length} event(s)`,
    details: `Window: ${timeWindowMinutes}m proximity / ${conflictWindowMinutes}m conflict · New flags: ${novel.length} · Total matched: ${candidates.length}`,
    isDemo: caseRecord.isDemo,
  });

  return { newFlagCount: novel.length, totalFlagCount: existingFlags.length + novel.length };
}

export async function updateFlagReview(params: {
  caseRecord: CaseRecord;
  flag: CorrelationFlag;
  reviewStatus: FlagReviewStatus;
  reviewNote: string;
}): Promise<void> {
  const path = `cases/${params.caseRecord.caseId}/flags/${params.flag.flagId}`;
  try {
    await updateDoc(doc(db, 'cases', params.caseRecord.caseId, 'flags', params.flag.flagId), {
      reviewStatus: params.reviewStatus,
      reviewNote: params.reviewNote.trim().slice(0, APP_LIMITS.REVIEW_NOTE_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  await syncCaseCounters(params.caseRecord.caseId);
  await recordAuditLog({
    caseId: params.caseRecord.caseId,
    caseTitle: params.caseRecord.title,
    action: 'FLAG_REVIEWED',
    summary: `Marked flag ${params.flag.flagId} as ${params.reviewStatus.toUpperCase()}`,
    details: params.flag.label,
    isDemo: params.caseRecord.isDemo,
  });
}

// ─── Synthetic Demo Case Loader & Safe Deletion ───────────────────
export async function loadSyntheticDemoCase(): Promise<string> {
  const { uid, email } = requireUid();
  const caseId = DEMO_CASE_ID;

  // Guard: do not re-seed if demo case already exists for this user
  const existingCases = await listCases();
  if (existingCases.some((c) => c.caseId === caseId)) {
    return caseId;
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'cases', caseId), {
    ...DEMO_CASE_META,
    ownerId: uid,
    isDemo: true,
    evidenceCount: DEMO_CSV_FILES.length,
    eventCount: 0,
    pendingFlagCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const allEventsForCorrelation: EventRecord[] = [];

  for (const csvFile of DEMO_CSV_FILES) {
    const encoded = new TextEncoder().encode(csvFile.content);
    const sha256Hash = await sha256HexFromBytes(encoded);
    const base64 = arrayBufferToBase64(encoded.buffer);
    const preview = await parseAndValidateCsv(csvFile.content, new Set());

    batch.set(doc(db, 'cases', caseId, 'evidence', csvFile.evidenceId), {
      evidenceId: csvFile.evidenceId,
      ownerId: uid,
      caseId,
      filename: csvFile.filename,
      mimeType: 'text/csv',
      sourceType: 'csv',
      sourceLabel: csvFile.sourceLabel,
      fileSizeBytes: encoded.byteLength,
      sha256Hash,
      chunkCount: 1,
      storageMode: 'firestore_chunks',
      lastVerificationResult: 'unverified',
      importedRowCount: preview.rows.length,
      importErrorCount: preview.rows.filter((r) => r.errors.length > 0).length,
      isDemo: true,
      uploadedByEmail: email.slice(0, 200),
      uploadedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'cases', caseId, 'evidence', csvFile.evidenceId, 'chunks', 'chunk-0'), {
      ownerId: uid,
      caseId,
      evidenceId: csvFile.evidenceId,
      index: 0,
      dataBase64: base64,
      isDemo: true,
      createdAt: serverTimestamp(),
    });

    preview.rows.forEach((row, idx) => {
      const eventId = `EVT-DEMO-${csvFile.sourceLabel.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase()}-${idx + 1}`;
      const evtDoc = {
        eventId,
        ownerId: uid,
        caseId,
        evidenceId: csvFile.evidenceId,
        sourceFilename: csvFile.filename,
        sourceRowNumber: row.rowNumber,
        source: row.source,
        eventDescription: row.eventDescription,
        rawTimestamp: row.rawTimestamp,
        parsedEpochMs: row.parsedEpochMs,
        hasValidTimestamp: row.hasValidTimestamp,
        timezoneStatus: row.timezoneStatus,
        entity: row.entity,
        location: row.location,
        recordHash: row.recordHash,
        importWarnings: [...row.errors, ...row.warnings].slice(0, 5).map((s) => s.slice(0, 200)),
        isDemo: true,
        createdAt: serverTimestamp(),
      };
      batch.set(doc(db, 'cases', caseId, 'events', eventId), evtDoc);
      allEventsForCorrelation.push({ ...evtDoc, createdAt: null });
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `cases/${caseId}`);
  }

  const demoCaseRecord: CaseRecord = {
    ...DEMO_CASE_META,
    ownerId: uid,
    isDemo: true,
    evidenceCount: DEMO_CSV_FILES.length,
    eventCount: allEventsForCorrelation.length,
    pendingFlagCount: 0,
    createdAt: null,
    updatedAt: null,
  };

  await executeAndPersistCorrelation({
    caseRecord: demoCaseRecord,
    events: allEventsForCorrelation,
    existingFlags: [],
    timeWindowMinutes: 15,
    conflictWindowMinutes: 5,
  });

  await recordAuditLog({
    caseId,
    caseTitle: DEMO_CASE_META.title,
    action: 'DEMO_LOADED',
    summary: `Loaded synthetic demonstration case ${caseId}`,
    details: `${DEMO_CSV_FILES.length} CSV sources · ${allEventsForCorrelation.length} events (includes missing timestamp, duplicate row, and potential inconsistency)`,
    isDemo: true,
  });

  return caseId;
}

export async function deleteSyntheticDemoCases(): Promise<number> {
  const { uid } = requireUid();
  const cases = await listCases();
  const demoCases = cases.filter((c) => c.isDemo);
  if (demoCases.length === 0) return 0;

  for (const dc of demoCases) {
    // Delete nested chunks first
    const evSnap = await getDocs(
      query(collection(db, `cases/${dc.caseId}/evidence`), where('ownerId', '==', uid), limit(200))
    );
    for (const evDoc of evSnap.docs) {
      const chSnap = await getDocs(
        query(
          collection(db, `cases/${dc.caseId}/evidence/${evDoc.id}/chunks`),
          where('ownerId', '==', uid),
          limit(20)
        )
      );
      for (const chDoc of chSnap.docs) {
        await deleteDoc(chDoc.ref);
      }
      await deleteDoc(evDoc.ref);
    }

    for (const sub of ['events', 'annotations', 'flags']) {
      const snap = await getDocs(
        query(collection(db, `cases/${dc.caseId}/${sub}`), where('ownerId', '==', uid), limit(1500))
      );
      for (const subDoc of snap.docs) {
        await deleteDoc(subDoc.ref);
      }
    }

    await deleteDoc(doc(db, 'cases', dc.caseId));
    await recordAuditLog({
      caseId: dc.caseId,
      caseTitle: dc.title,
      action: 'DEMO_DELETED',
      summary: `Removed synthetic demo case ${dc.caseId}`,
      details: 'User-created real cases were not modified.',
      isDemo: true,
    });
  }

  return demoCases.length;
}
