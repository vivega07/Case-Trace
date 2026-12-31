import Papa from 'papaparse';
import {
  APP_LIMITS,
  type CsvPreviewResult,
  type EvidenceSourceType,
  type ParsedCsvRowPreview,
  type TimezoneStatus,
} from '../types/forensic';

export function generateId(prefix: string): string {
  const randomBytes = new Uint8Array(6);
  crypto.getRandomValues(randomBytes);
  const hex = Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `${prefix}-${hex}`;
}

export function generateCaseId(): string {
  const year = new Date().getUTCFullYear();
  const randomBytes = new Uint8Array(3);
  crypto.getRandomValues(randomBytes);
  const hex = Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `CT-${year}-${hex}`;
}

export async function sha256HexFromBytes(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const view =
    bytes instanceof Uint8Array
      ? bytes
      : new Uint8Array(bytes);
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256HexFromText(text: string): Promise<string> {
  const encoded = new TextEncoder().encode(text);
  return sha256HexFromBytes(encoded);
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function splitBase64IntoChunks(
  base64: string,
  chunkLength = APP_LIMITS.CHUNK_BASE64_LENGTH
): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < base64.length; i += chunkLength) {
    chunks.push(base64.slice(i, i + chunkLength));
  }
  return chunks;
}

export function detectSourceType(filename: string, mimeType: string): EvidenceSourceType | null {
  const lower = filename.toLowerCase();
  const mime = mimeType.toLowerCase();
  if (lower.endsWith('.csv') || mime === 'text/csv' || mime === 'application/vnd.ms-excel') {
    return 'csv';
  }
  if (lower.endsWith('.pdf') || mime === 'application/pdf') {
    return 'pdf';
  }
  if (
    mime.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp|tiff?)$/.test(lower)
  ) {
    return 'image';
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatFirestoreTimestamp(
  value: { toDate?: () => Date } | null | undefined
): string {
  if (!value || typeof value.toDate !== 'function') return 'Pending';
  try {
    const d = value.toDate();
    return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  } catch {
    return 'Unavailable';
  }
}

/**
 * Parses a timestamp string WITHOUT mutating the original string and WITHOUT
 * silently guessing an unknown timezone offset.
 * - Explicit offset (e.g. +05:30, -04:00) -> explicit_offset
 * - Trailing Z -> utc_z
 * - YYYY-MM-DD HH:mm(:ss)? or YYYY-MM-DDTHH:mm(:ss)? -> no_timezone (nominal UTC parse used strictly for ordering, flagged as uncertain)
 * - Missing or unparseable -> missing_or_invalid
 */
export function parseRawTimestamp(raw: string): {
  parsedEpochMs: number | null;
  hasValidTimestamp: boolean;
  timezoneStatus: TimezoneStatus;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      parsedEpochMs: null,
      hasValidTimestamp: false,
      timezoneStatus: 'missing_or_invalid',
    };
  }

  // Case 1: Explicit UTC 'Z'
  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?Z$/i.test(trimmed)) {
    const normalized = trimmed.replace(' ', 'T');
    const ms = Date.parse(normalized);
    if (!Number.isNaN(ms)) {
      return { parsedEpochMs: ms, hasValidTimestamp: true, timezoneStatus: 'utc_z' };
    }
  }

  // Case 2: Explicit numeric offset (+HH:MM, -HH:MM, +HHMM)
  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    const normalized = trimmed.replace(' ', 'T');
    const ms = Date.parse(normalized);
    if (!Number.isNaN(ms)) {
      return { parsedEpochMs: ms, hasValidTimestamp: true, timezoneStatus: 'explicit_offset' };
    }
  }

  // Case 3: Naive local timestamp without timezone info (preserve uncertainty!)
  const naiveMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/
  );
  if (naiveMatch) {
    const [, y, mo, d, h, mi, s = '0', frac = '0'] = naiveMatch;
    const year = Number(y);
    const month = Number(mo);
    const day = Number(d);
    const hour = Number(h);
    const minute = Number(mi);
    const second = Number(s);
    const milli = Number(frac.padEnd(3, '0'));
    if (
      month >= 1 && month <= 12 &&
      day >= 1 && day <= 31 &&
      hour >= 0 && hour <= 23 &&
      minute >= 0 && minute <= 59 &&
      second >= 0 && second <= 59
    ) {
      // Nominal ordering epoch only; timezoneStatus explicitly preserves uncertainty.
      const ms = Date.UTC(year, month - 1, day, hour, minute, second, milli);
      const check = new Date(ms);
      if (
        check.getUTCFullYear() === year &&
        check.getUTCMonth() === month - 1 &&
        check.getUTCDate() === day
      ) {
        return { parsedEpochMs: ms, hasValidTimestamp: true, timezoneStatus: 'no_timezone' };
      }
    }
  }

  // Case 4: Date-only YYYY-MM-DD (no time, no timezone)
  const dateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const [, y, mo, d] = dateOnly;
    const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), 0, 0, 0);
    if (!Number.isNaN(ms)) {
      return { parsedEpochMs: ms, hasValidTimestamp: true, timezoneStatus: 'no_timezone' };
    }
  }

  return {
    parsedEpochMs: null,
    hasValidTimestamp: false,
    timezoneStatus: 'missing_or_invalid',
  };
}

export function getTimezoneLabel(status: TimezoneStatus): string {
  switch (status) {
    case 'utc_z':
      return 'UTC (Z)';
    case 'explicit_offset':
      return 'Explicit offset';
    case 'no_timezone':
      return 'Timezone unspecified';
    case 'missing_or_invalid':
      return 'Missing / invalid timestamp';
  }
}

export async function computeEventRecordHash(
  source: string,
  eventDescription: string,
  rawTimestamp: string,
  entity: string,
  location: string
): Promise<string> {
  const canonical = [
    source.trim().toLowerCase(),
    eventDescription.trim().toLowerCase(),
    rawTimestamp.trim(),
    entity.trim().toLowerCase(),
    location.trim().toLowerCase(),
  ].join('||');
  return sha256HexFromText(canonical);
}

const REQUIRED_CSV_COLUMNS = ['source', 'event_description', 'timestamp', 'entity'] as const;

export async function parseAndValidateCsv(
  csvText: string,
  existingRecordHashes: Set<string> = new Set()
): Promise<CsvPreviewResult> {
  const parsed = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (header) => header.trim().toLowerCase(),
  });

  const detectedColumns = (parsed.meta.fields || []).map((f) => f.trim().toLowerCase());
  const missingColumns = REQUIRED_CSV_COLUMNS.filter((col) => !detectedColumns.includes(col));
  const validColumns = missingColumns.length === 0;

  const seenInFile = new Set<string>();
  const rows: ParsedCsvRowPreview[] = [];

  for (let idx = 0; idx < parsed.data.length; idx++) {
    const rawRow = parsed.data[idx] || {};
    // Row 1 is header, so first data row is row 2 in source file
    const rowNumber = idx + 2;

    const source = String(rawRow.source ?? '').trim().slice(0, APP_LIMITS.SOURCE_LABEL_MAX);
    const eventDescription = String(rawRow.event_description ?? '')
      .trim()
      .slice(0, APP_LIMITS.EVENT_DESC_MAX);
    const rawTimestamp = String(rawRow.timestamp ?? '').trim().slice(0, APP_LIMITS.RAW_TS_MAX);
    const entity = String(rawRow.entity ?? '').trim().slice(0, APP_LIMITS.ENTITY_MAX);
    const location = String(rawRow.location ?? '').trim().slice(0, APP_LIMITS.LOCATION_MAX);

    const warnings: string[] = [];
    const errors: string[] = [];

    if (!source) warnings.push('Missing source value');
    if (!eventDescription) warnings.push('Missing event description');
    if (!entity) warnings.push('Missing entity value');

    const ts = parseRawTimestamp(rawTimestamp);
    if (!rawTimestamp) {
      warnings.push('Missing timestamp — will appear under Unknown/Missing section');
    } else if (!ts.hasValidTimestamp) {
      errors.push(`Unparseable timestamp format: "${rawTimestamp}"`);
      warnings.push('Original timestamp preserved verbatim under Unknown/Missing section');
    } else if (ts.timezoneStatus === 'no_timezone') {
      warnings.push('No timezone offset recorded; chronology preserves timezone uncertainty');
    }

    const recordHash = await computeEventRecordHash(
      source,
      eventDescription,
      rawTimestamp,
      entity,
      location
    );
    const isDuplicateInFile = seenInFile.has(recordHash);
    const isDuplicateInCase = existingRecordHashes.has(recordHash);
    if (isDuplicateInFile) {
      warnings.push('Exact duplicate of an earlier row in this CSV');
    }
    if (isDuplicateInCase) {
      warnings.push('Matches an observation already imported into this case');
    }
    seenInFile.add(recordHash);

    rows.push({
      rowNumber,
      source,
      eventDescription,
      rawTimestamp,
      parsedEpochMs: ts.parsedEpochMs,
      hasValidTimestamp: ts.hasValidTimestamp,
      timezoneStatus: ts.timezoneStatus,
      entity,
      location,
      recordHash,
      warnings,
      errors,
      isDuplicateInFile,
      isDuplicateInCase,
    });
  }

  return {
    validColumns,
    missingColumns: [...missingColumns],
    detectedColumns,
    rows,
    totalRows: rows.length,
    cleanRowCount: rows.filter((r) => r.errors.length === 0 && r.warnings.length === 0).length,
    warningRowCount: rows.filter((r) => r.warnings.length > 0).length,
    duplicateRowCount: rows.filter((r) => r.isDuplicateInFile || r.isDuplicateInCase).length,
    missingTimestampCount: rows.filter((r) => !r.hasValidTimestamp).length,
    errorCount: rows.reduce((sum, r) => sum + r.errors.length, 0) + (validColumns ? 0 : 1),
  };
}
