import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  type CaseRecord,
  type CorrelationFlag,
  type EventAnnotation,
  type EventRecord,
  type EvidenceRecord,
} from '../types/forensic';
import { formatFileSize, formatFirestoreTimestamp, getTimezoneLabel } from './forensics';

interface ReportPayload {
  caseRecord: CaseRecord;
  evidence: EvidenceRecord[];
  events: EventRecord[];
  annotations: EventAnnotation[];
  flags: CorrelationFlag[];
  generatedByEmail: string;
}

export function generateInvestigationPdfReport(payload: ReportPayload): string {
  const { caseRecord, evidence, events, annotations, flags, generatedByEmail } = payload;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const generatedAt = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

  // Header Banner
  doc.setFillColor(11, 17, 32);
  doc.rect(0, 0, pageWidth, 84, 'F');
  doc.setTextColor(241, 245, 249);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('CASETRACE', 40, 36);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(148, 163, 184);
  doc.text('Investigation Timeline & Evidence Correlation Report', 40, 52);
  doc.text(`Generated: ${generatedAt}  |  Prepared by: ${generatedByEmail || 'Authenticated User'}`, 40, 68);

  if (caseRecord.isDemo) {
    doc.setFillColor(120, 53, 15);
    doc.rect(pageWidth - 190, 22, 150, 24, 'F');
    doc.setTextColor(254, 243, 199);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('SYNTHETIC DEMO CASE', pageWidth - 115, 37, { align: 'center' });
  }

  let y = 108;

  // Section 1: Case Details
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('1. Case Overview', 40, y);
  y += 10;

  autoTable(doc, {
    startY: y,
    margin: { left: 40, right: 40 },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [26, 37, 59], textColor: [241, 245, 249] },
    body: [
      ['Case ID', caseRecord.caseId, 'Status', caseRecord.status.replace('_', ' ').toUpperCase()],
      ['Title', caseRecord.title, 'Incident Date', caseRecord.incidentDate || 'Not specified'],
      ['Description', caseRecord.description || '—', 'Synthetic Demo', caseRecord.isDemo ? 'Yes' : 'No'],
      [
        'Summary Counts',
        `${evidence.length} Evidence File(s) · ${events.length} Event(s) · ${flags.length} Flag(s)`,
        'Pending Review Flags',
        String(flags.filter((f) => f.reviewStatus === 'pending').length),
      ],
    ],
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;

  // Section 2: Evidence Inventory & SHA-256 Hashes
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('2. Evidence Inventory & SHA-256 Digests', 40, y);
  y += 8;

  autoTable(doc, {
    startY: y,
    margin: { left: 40, right: 40 },
    theme: 'striped',
    styles: { fontSize: 7.5, cellPadding: 4, overflow: 'linebreak' },
    headStyles: { fillColor: [26, 37, 59], textColor: [241, 245, 249] },
    head: [['Filename', 'Source', 'Type', 'Size', 'SHA-256 Hash', 'Integrity Check']],
    body:
      evidence.length > 0
        ? evidence.map((ev) => [
            ev.filename,
            ev.sourceLabel,
            ev.sourceType.toUpperCase(),
            formatFileSize(ev.fileSizeBytes),
            ev.sha256Hash,
            ev.lastVerificationResult === 'matched'
              ? `Matched (${formatFirestoreTimestamp(ev.lastVerifiedAt)})`
              : ev.lastVerificationResult === 'mismatch'
              ? 'MISMATCH'
              : 'Unverified',
          ])
        : [['No evidence files uploaded yet.', '', '', '', '', '']],
    columnStyles: {
      4: { font: 'courier', fontSize: 6.2, cellWidth: 160 },
    },
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Note: A matching SHA-256 digest confirms byte-level consistency with the recorded upload hash only. It does not establish authenticity, chain of custody prior to upload, or lawful collection.',
    40,
    y,
    { maxWidth: pageWidth - 80 }
  );
  y += 28;

  // Section 3: Chronological Timeline (valid timestamps)
  const validEvents = [...events]
    .filter((e) => e.hasValidTimestamp && typeof e.parsedEpochMs === 'number')
    .sort((a, b) => (a.parsedEpochMs ?? 0) - (b.parsedEpochMs ?? 0));
  const missingEvents = events.filter((e) => !e.hasValidTimestamp);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('3. Chronological Event Observations (Valid Timestamps)', 40, y);
  y += 8;

  autoTable(doc, {
    startY: y,
    margin: { left: 40, right: 40 },
    theme: 'striped',
    styles: { fontSize: 7.5, cellPadding: 4, overflow: 'linebreak' },
    headStyles: { fillColor: [26, 37, 59], textColor: [241, 245, 249] },
    head: [['Raw Timestamp (Preserved)', 'TZ Status', 'Source', 'Description', 'Entity', 'File / Row']],
    body:
      validEvents.length > 0
        ? validEvents.map((e) => [
            e.rawTimestamp,
            getTimezoneLabel(e.timezoneStatus),
            e.source || '—',
            e.eventDescription || '—',
            e.entity || '—',
            `${e.sourceFilename} : R${e.sourceRowNumber}`,
          ])
        : [['No timestamped event records imported.', '', '', '', '', '']],
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;

  // Section 3b: Missing / Unknown Timestamps
  if (missingEvents.length > 0) {
    if (y > 680) {
      doc.addPage();
      y = 48;
    }
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('3b. Observations With Missing or Unparseable Timestamps', 40, y);
    y += 8;
    autoTable(doc, {
      startY: y,
      margin: { left: 40, right: 40 },
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 4, overflow: 'linebreak' },
      headStyles: { fillColor: [120, 53, 15], textColor: [254, 243, 199] },
      head: [['Raw Value', 'Source', 'Description', 'Entity', 'File / Row']],
      body: missingEvents.map((e) => [
        e.rawTimestamp || '(empty)',
        e.source || '—',
        e.eventDescription || '—',
        e.entity || '—',
        `${e.sourceFilename} : R${e.sourceRowNumber}`,
      ]),
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
  }

  // Section 4: Correlation Analysis Flags
  if (y > 660) {
    doc.addPage();
    y = 48;
  }
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('4. Correlation Engine Analysis Flags', 40, y);
  y += 8;

  autoTable(doc, {
    startY: y,
    margin: { left: 40, right: 40 },
    theme: 'striped',
    styles: { fontSize: 7.3, cellPadding: 4, overflow: 'linebreak' },
    headStyles: { fillColor: [26, 37, 59], textColor: [241, 245, 249] },
    head: [['Type', 'Label', 'Explanation', 'Sources', 'Review']],
    body:
      flags.length > 0
        ? flags.map((f) => [
            f.flagType,
            f.label,
            f.explanation,
            f.supportingSources.join('; '),
            `${f.reviewStatus.toUpperCase()}${f.reviewNote ? ` — ${f.reviewNote}` : ''}`,
          ])
        : [['No analysis flags generated yet. Run the Correlation Engine to evaluate case events.', '', '', '', '']],
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;

  // Section 5: Investigator Notes & Separate Event Annotations
  if (y > 660) {
    doc.addPage();
    y = 48;
  }
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('5. Investigator Notes & Separate Annotations', 40, y);
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  const notesText = caseRecord.investigatorNotes?.trim() || 'No general investigator notes recorded.';
  const noteLines = doc.splitTextToSize(notesText, pageWidth - 80) as string[];
  doc.text(noteLines, 40, y);
  y += noteLines.length * 11 + 12;

  if (annotations.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: 40, right: 40 },
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 4, overflow: 'linebreak' },
      headStyles: { fillColor: [26, 37, 59], textColor: [241, 245, 249] },
      head: [['Event ID', 'Investigator Note', 'Proposed Interpretation', 'Author / Time']],
      body: annotations.map((a) => [
        a.eventId,
        a.note,
        a.proposedCorrection || '—',
        `${a.createdByEmail}\n${formatFirestoreTimestamp(a.createdAt)}`,
      ]),
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
  }

  // Section 6: Forensic Limitations & Disclaimers
  if (y > 640) {
    doc.addPage();
    y = 48;
  }
  doc.setFillColor(241, 245, 249);
  doc.rect(40, y, pageWidth - 80, 112, 'F');
  doc.setDrawColor(148, 163, 184);
  doc.rect(40, y, pageWidth - 80, 112, 'S');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('6. Forensic Limitations, Methodology & Legal Disclaimer', 52, y + 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(51, 65, 85);
  const disclaimers = [
    '• Investigation-Support Prototype: CaseTrace is an academic/investigative support prototype, NOT a certified forensic evidence management system.',
    '• Observations vs. Facts: Every imported event represents an observation recorded by a source, not an established fact.',
    '• Preserved Raw Data: Original timestamp strings are preserved verbatim. Unknown timezones are flagged rather than assumed.',
    '• No Automated Verdicts: Analysis flags identify potential inconsistencies, duplicates, or temporal proximity only. They NEVER constitute proof of deception, guilt, innocence, or an established alibi.',
    '• Integrity Hashes: Matching SHA-256 digests confirm byte-level equality with the uploaded file copy only; they do not prove source authenticity or lawful collection.',
  ];
  let dy = y + 34;
  for (const line of disclaimers) {
    const wrapped = doc.splitTextToSize(line, pageWidth - 104) as string[];
    doc.text(wrapped, 52, dy);
    dy += wrapped.length * 9.5 + 3;
  }

  const filename = `CaseTrace_${caseRecord.caseId}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
  return filename;
}
