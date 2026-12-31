import type { Timestamp } from 'firebase/firestore';

export type CaseStatus = 'active' | 'under_review' | 'closed' | 'archived';

export interface CaseRecord {
  caseId: string;
  ownerId: string;
  title: string;
  description: string;
  incidentDate: string;
  status: CaseStatus;
  investigatorNotes: string;
  isDemo: boolean;
  evidenceCount: number;
  eventCount: number;
  pendingFlagCount: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type EvidenceSourceType = 'csv' | 'pdf' | 'image';
export type VerificationResult = 'unverified' | 'matched' | 'mismatch';

export interface EvidenceRecord {
  evidenceId: string;
  ownerId: string;
  caseId: string;
  filename: string;
  mimeType: string;
  sourceType: EvidenceSourceType;
  sourceLabel: string;
  fileSizeBytes: number;
  sha256Hash: string;
  chunkCount: number;
  storageMode: 'firestore_chunks';
  lastVerificationResult: VerificationResult;
  lastVerifiedAt?: Timestamp | null;
  importedRowCount: number;
  importErrorCount: number;
  isDemo: boolean;
  uploadedByEmail: string;
  uploadedAt: Timestamp | null;
}

export interface EvidenceChunkRecord {
  ownerId: string;
  caseId: string;
  evidenceId: string;
  index: number;
  dataBase64: string;
  isDemo: boolean;
  createdAt: Timestamp | null;
}

export type TimezoneStatus =
  | 'explicit_offset'
  | 'utc_z'
  | 'no_timezone'
  | 'missing_or_invalid';

export interface EventRecord {
  eventId: string;
  ownerId: string;
  caseId: string;
  evidenceId: string;
  sourceFilename: string;
  sourceRowNumber: number;
  source: string;
  eventDescription: string;
  rawTimestamp: string;
  parsedEpochMs?: number | null;
  hasValidTimestamp: boolean;
  timezoneStatus: TimezoneStatus;
  entity: string;
  location: string;
  recordHash: string;
  importWarnings: string[];
  isDemo: boolean;
  createdAt: Timestamp | null;
}

export interface EventAnnotation {
  annotationId: string;
  ownerId: string;
  caseId: string;
  eventId: string;
  note: string;
  proposedCorrection: string;
  createdByEmail: string;
  isDemo: boolean;
  createdAt: Timestamp | null;
}

export type FlagType =
  | 'DUPLICATE_RECORD'
  | 'REPEATED_ENTITY'
  | 'TIME_PROXIMITY'
  | 'POTENTIAL_INCONSISTENCY'
  | 'MISSING_DATA'
  | 'CROSS_SOURCE_ASSOCIATION';

export type FlagSeverity = 'info' | 'warning' | 'high';
export type FlagReviewStatus = 'pending' | 'reviewed' | 'dismissed';

export interface CorrelationFlag {
  flagId: string;
  ownerId: string;
  caseId: string;
  flagType: FlagType;
  severity: FlagSeverity;
  label: string;
  explanation: string;
  relatedEventIds: string[];
  supportingSources: string[];
  reviewStatus: FlagReviewStatus;
  reviewNote: string;
  fingerprint: string;
  isDemo: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type AuditAction =
  | 'CASE_CREATED'
  | 'CASE_UPDATED'
  | 'CASE_ARCHIVED'
  | 'EVIDENCE_UPLOADED'
  | 'EVENTS_IMPORTED'
  | 'HASH_VERIFIED'
  | 'HASH_MISMATCH'
  | 'ANALYSIS_EXECUTED'
  | 'FLAG_REVIEWED'
  | 'ANNOTATION_ADDED'
  | 'REPORT_GENERATED'
  | 'DEMO_LOADED'
  | 'DEMO_DELETED';

export interface AuditLogEntry {
  logId: string;
  ownerId: string;
  caseId: string;
  caseTitle: string;
  action: AuditAction;
  summary: string;
  details: string;
  actorEmail: string;
  isDemo: boolean;
  createdAt: Timestamp | null;
}

export interface ParsedCsvRowPreview {
  rowNumber: number;
  source: string;
  eventDescription: string;
  rawTimestamp: string;
  parsedEpochMs: number | null;
  hasValidTimestamp: boolean;
  timezoneStatus: TimezoneStatus;
  entity: string;
  location: string;
  recordHash: string;
  warnings: string[];
  errors: string[];
  isDuplicateInFile: boolean;
  isDuplicateInCase: boolean;
}

export interface CsvPreviewResult {
  validColumns: boolean;
  missingColumns: string[];
  detectedColumns: string[];
  rows: ParsedCsvRowPreview[];
  totalRows: number;
  cleanRowCount: number;
  warningRowCount: number;
  duplicateRowCount: number;
  missingTimestampCount: number;
  errorCount: number;
}

export type AppSection =
  | 'dashboard'
  | 'cases'
  | 'evidence'
  | 'timeline'
  | 'correlation'
  | 'graph'
  | 'reports'
  | 'audit';

export const APP_LIMITS = {
  MAX_FILE_BYTES: 1_850_000,
  CHUNK_BASE64_LENGTH: 520_000,
  MAX_CHUNKS: 6,
  CASE_TITLE_MAX: 140,
  CASE_DESC_MAX: 2000,
  NOTES_MAX: 4000,
  SOURCE_LABEL_MAX: 120,
  EVENT_DESC_MAX: 1000,
  RAW_TS_MAX: 100,
  ENTITY_MAX: 200,
  LOCATION_MAX: 200,
  REVIEW_NOTE_MAX: 1000,
  ANNOTATION_NOTE_MAX: 1500,
} as const;
