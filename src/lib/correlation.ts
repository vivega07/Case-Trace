import {
  type EventRecord,
  type FlagSeverity,
  type FlagType,
} from '../types/forensic';
import { sha256HexFromText } from './forensics';

export interface CandidateFlag {
  flagType: FlagType;
  severity: FlagSeverity;
  label: string;
  explanation: string;
  relatedEventIds: string[];
  supportingSources: string[];
  fingerprint: string;
}

export interface CorrelationOptions {
  timeWindowMinutes: number;
  conflictWindowMinutes: number;
}

const DEFAULT_OPTIONS: CorrelationOptions = {
  timeWindowMinutes: 15,
  conflictWindowMinutes: 5,
};

function makeSourceRefs(events: EventRecord[]): string[] {
  const unique = new Set<string>();
  for (const e of events) {
    unique.add(`${e.source || 'Unknown'} (${e.sourceFilename}:R${e.sourceRowNumber})`);
    if (unique.size >= 10) break;
  }
  return Array.from(unique);
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

function inferExplicitLocation(event: EventRecord): string | null {
  if (event.location && event.location.trim()) {
    return event.location.trim().toLowerCase();
  }
  const ent = event.entity.trim().toLowerCase();
  if (
    /\b(entrance|exit|bay|lobby|gate|hall|corridor|office|vault|room|garage|parking|street|dock|roof|server|warehouse)\b/.test(
      ent
    )
  ) {
    return ent;
  }
  return null;
}

async function makeFingerprint(flagType: FlagType, keyParts: string[]): Promise<string> {
  const sorted = [...keyParts].sort().join('|');
  return sha256HexFromText(`${flagType}::${sorted}`);
}

/**
 * Deterministic Evidence Correlation Engine.
 * All flags are strictly explainable, traceable to event IDs and source rows,
 * and use cautious forensic phrasing (POTENTIAL INCONSISTENCY, never PROOF OF DECEPTION).
 */
export async function runCorrelationEngine(
  events: EventRecord[],
  options: Partial<CorrelationOptions> = {}
): Promise<CandidateFlag[]> {
  const cfg: CorrelationOptions = {
    timeWindowMinutes: Math.max(1, Math.min(1440, options.timeWindowMinutes ?? DEFAULT_OPTIONS.timeWindowMinutes)),
    conflictWindowMinutes: Math.max(1, Math.min(240, options.conflictWindowMinutes ?? DEFAULT_OPTIONS.conflictWindowMinutes)),
  };

  const results: CandidateFlag[] = [];
  const seenFingerprints = new Set<string>();

  const pushFlag = async (
    flagType: FlagType,
    severity: FlagSeverity,
    label: string,
    explanation: string,
    relatedEvents: EventRecord[],
    fingerprintParts: string[]
  ) => {
    const fingerprint = await makeFingerprint(flagType, fingerprintParts);
    if (seenFingerprints.has(fingerprint)) return;
    seenFingerprints.add(fingerprint);
    results.push({
      flagType,
      severity,
      label: label.slice(0, 140),
      explanation: explanation.slice(0, 1500),
      relatedEventIds: relatedEvents.slice(0, 20).map((e) => e.eventId),
      supportingSources: makeSourceRefs(relatedEvents),
      fingerprint,
    });
  };

  // 1. Exact duplicate record detection
  const byRecordHash = new Map<string, EventRecord[]>();
  for (const e of events) {
    const list = byRecordHash.get(e.recordHash) ?? [];
    list.push(e);
    byRecordHash.set(e.recordHash, list);
  }
  for (const [hash, group] of byRecordHash.entries()) {
    if (group.length > 1) {
      const sample = group[0];
      await pushFlag(
        'DUPLICATE_RECORD',
        'warning',
        'Exact duplicate observation record',
        `${group.length} imported rows share identical source ("${sample.source || 'unspecified'}"), description ("${sample.eventDescription.slice(0, 90)}"), raw timestamp ("${sample.rawTimestamp || 'missing'}"), and entity ("${sample.entity || 'unspecified'}"). Verify whether this reflects duplicate log export or genuinely repeated logging.`,
        group,
        [hash]
      );
    }
  }

  // 2. Missing or incomplete data detection
  for (const e of events) {
    const missing: string[] = [];
    if (!e.rawTimestamp.trim()) missing.push('timestamp');
    else if (!e.hasValidTimestamp) missing.push('valid parseable timestamp');
    if (!e.source.trim()) missing.push('source');
    if (!e.eventDescription.trim()) missing.push('event description');
    if (!e.entity.trim()) missing.push('entity');

    if (missing.length > 0) {
      await pushFlag(
        'MISSING_DATA',
        !e.hasValidTimestamp ? 'warning' : 'info',
        `Missing data: ${missing.join(', ')}`,
        `Source record ${e.sourceFilename} row ${e.sourceRowNumber} is missing or contains unparseable values for: ${missing.join(', ')}. Raw values have been preserved verbatim without automatic imputation.`,
        [e],
        [e.eventId, ...missing]
      );
    }
  }

  // 3. Repeated entity detection & Cross-source associations
  const byEntity = new Map<string, EventRecord[]>();
  for (const e of events) {
    const ent = normalizeText(e.entity);
    if (!ent) continue;
    const list = byEntity.get(ent) ?? [];
    list.push(e);
    byEntity.set(ent, list);
  }

  for (const [, group] of byEntity.entries()) {
    const displayEntity = group[0].entity.trim();
    if (group.length >= 2) {
      await pushFlag(
        'REPEATED_ENTITY',
        'info',
        `Repeated entity: ${displayEntity}`,
        `Entity "${displayEntity}" appears in ${group.length} recorded observations across the imported case dataset. Repetition indicates co-reference in logs and requires contextual review.`,
        group,
        ['entity', normalizeText(displayEntity), ...group.map((g) => g.eventId)]
      );
    }

    const distinctSources = new Set(group.map((g) => normalizeText(g.source)).filter(Boolean));
    if (distinctSources.size >= 2) {
      const sourceNames = Array.from(new Set(group.map((g) => g.source.trim()).filter(Boolean)));
      await pushFlag(
        'CROSS_SOURCE_ASSOCIATION',
        'info',
        `Cross-source association: ${displayEntity}`,
        `Entity "${displayEntity}" is referenced by ${distinctSources.size} distinct recorded sources (${sourceNames.join(', ')}). Confirm whether references identify the same physical person, object, or location.`,
        group,
        ['cross', normalizeText(displayEntity), ...sourceNames.map(normalizeText)]
      );
    }
  }

  // 4. Time proximity & Potential timestamp inconsistencies
  const timed = events
    .filter((e) => e.hasValidTimestamp && typeof e.parsedEpochMs === 'number')
    .sort((a, b) => (a.parsedEpochMs ?? 0) - (b.parsedEpochMs ?? 0));

  const windowMs = cfg.timeWindowMinutes * 60_000;
  const conflictMs = cfg.conflictWindowMinutes * 60_000;

  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      const a = timed[i];
      const b = timed[j];
      const deltaMs = Math.abs((b.parsedEpochMs ?? 0) - (a.parsedEpochMs ?? 0));
      if (deltaMs > windowMs) break;

      // Skip identical duplicate pairs (handled by DUPLICATE_RECORD)
      if (a.recordHash === b.recordHash) continue;

      const deltaMinutes = (deltaMs / 60_000).toFixed(1);
      const sameSource = normalizeText(a.source) === normalizeText(b.source);
      const sameEntity =
        Boolean(a.entity.trim()) &&
        normalizeText(a.entity) === normalizeText(b.entity);
      const locA = inferExplicitLocation(a);
      const locB = inferExplicitLocation(b);
      const differentExplicitLocations =
        Boolean(a.location.trim()) &&
        Boolean(b.location.trim()) &&
        normalizeText(a.location) !== normalizeText(b.location);
      const differentInferredLocations = Boolean(locA && locB && locA !== locB);
      const hasTimezoneUncertainty =
        a.timezoneStatus === 'no_timezone' || b.timezoneStatus === 'no_timezone';

      // Potential inconsistency: same entity at different explicit locations within conflict window
      // OR mixed timezone formats referencing same entity near same nominal time
      if (
        sameEntity &&
        deltaMs <= conflictMs &&
        (differentExplicitLocations || differentInferredLocations)
      ) {
        const tzNote = hasTimezoneUncertainty
          ? ' Note: at least one source lacks an explicit timezone offset, which may explain the apparent overlap.'
          : '';
        await pushFlag(
          'POTENTIAL_INCONSISTENCY',
          'high',
          `POTENTIAL INCONSISTENCY: ${a.entity.trim()} at distinct locations`,
          `Entity "${a.entity.trim()}" is recorded by "${a.source}" (${a.rawTimestamp}, ${a.location || locA}) and "${b.source}" (${b.rawTimestamp}, ${b.location || locB}) within ${deltaMinutes} min. This is flagged as a potential inconsistency for investigator verification — clock skew, timezone offset differences, or shared identifiers must be ruled out.${tzNote}`,
          [a, b],
          ['loc-conflict', a.eventId, b.eventId]
        );
        continue;
      }

      if (
        sameEntity &&
        !sameSource &&
        a.timezoneStatus !== b.timezoneStatus &&
        deltaMs <= conflictMs
      ) {
        await pushFlag(
          'POTENTIAL_INCONSISTENCY',
          'warning',
          `POTENTIAL INCONSISTENCY: Timezone mismatch for ${a.entity.trim()}`,
          `Observations for "${a.entity.trim()}" from "${a.source}" (${a.rawTimestamp}, ${a.timezoneStatus}) and "${b.source}" (${b.rawTimestamp}, ${b.timezoneStatus}) differ in timezone precision and fall within ${deltaMinutes} min nominally.`,
          [a, b],
          ['tz-conflict', a.eventId, b.eventId]
        );
        continue;
      }

      // Cross-source time proximity (bounded to avoid quadratic flood)
      if (!sameSource && (sameEntity || deltaMs <= conflictMs)) {
        await pushFlag(
          'TIME_PROXIMITY',
          sameEntity ? 'warning' : 'info',
          `Events within ${cfg.timeWindowMinutes} min (${deltaMinutes} min apart)`,
          `"${a.source}" (${a.rawTimestamp}: ${a.eventDescription.slice(0, 70)}) and "${b.source}" (${b.rawTimestamp}: ${b.eventDescription.slice(0, 70)}) occur ${deltaMinutes} min apart nominally.${
            hasTimezoneUncertainty
              ? ' At least one timestamp has no recorded timezone.'
              : ''
          }`,
          [a, b],
          ['prox', a.eventId, b.eventId, String(cfg.timeWindowMinutes)]
        );
      }
    }
  }

  return results;
}
