/**
 * Synthetic Demonstration Dataset for CaseTrace.
 * Clearly labelled as non-evidentiary synthetic training data.
 */

export const DEMO_CASE_ID = 'CT-DEMO-2026-01';

export interface DemoCsvFile {
  evidenceId: string;
  filename: string;
  sourceLabel: string;
  content: string;
}

export const DEMO_CASE_META = {
  caseId: DEMO_CASE_ID,
  title: '[SYNTHETIC DEMO] Harbor Warehouse After-Hours Entry',
  description:
    'Clearly labelled synthetic demonstration case created for training and workflow verification. Includes three independent log sources, repeated entities, an exact duplicate row, a missing timestamp observation, and a potential timestamp inconsistency requiring investigator verification. Contains zero real-world investigative records.',
  incidentDate: '2026-12-20',
  status: 'active' as const,
  investigatorNotes:
    'SYNTHETIC DEMO NOTE: Compare CCTV_A timestamps against Access_Badge_Log for timezone offset drift. Notice Jordan Ellis appears at two locations within 2 minutes without explicit timezone offsets on CCTV_A or Witness notes.',
};

export const DEMO_CSV_FILES: DemoCsvFile[] = [
  {
    evidenceId: 'EV-DEMO-CCTV',
    filename: 'CCTV_A_Log.csv',
    sourceLabel: 'CCTV_A',
    content: [
      'source,event_description,timestamp,entity,location',
      'CCTV_A,Exterior perimeter motion sensor triggered,2026-12-20 20:10:00,Main Entrance,Main Entrance',
      'CCTV_A,Side door opened from interior latch,2026-12-20 20:15:00,Main Entrance,Main Entrance',
      'CCTV_A,Individual wearing dark coat observed near keypad,2026-12-20 20:17:00,Jordan Ellis,Main Entrance',
      'CCTV_A,Individual wearing dark coat observed near keypad,2026-12-20 20:17:00,Jordan Ellis,Main Entrance',
      'CCTV_A,White delivery van parked at north apron,2026-12-20 20:22:00,Vehicle_01,North Parking',
    ].join('\n'),
  },
  {
    evidenceId: 'EV-DEMO-BADGE',
    filename: 'Access_Badge_Log.csv',
    sourceLabel: 'Badge_System',
    content: [
      'source,event_description,timestamp,entity,location',
      'Badge_System,Keycard scan accepted at rear dock door,2026-12-20T20:18:30Z,Jordan Ellis,Loading Bay',
      'Badge_System,Keycard scan denied at server corridor,2026-12-20T20:24:00Z,Badge_4412,Server Corridor',
      'Badge_System,Storage cage latch opened by keypad override,2026-12-20T20:27:15Z,Badge_4412,Storage Cage',
      'Badge_System,Rear dock door forced-open alarm cleared,2026-12-20T20:33:00Z,Loading Bay,Loading Bay',
    ].join('\n'),
  },
  {
    evidenceId: 'EV-DEMO-WITNESS',
    filename: 'Witness_Statement_Log.csv',
    sourceLabel: 'Witness_01',
    content: [
      'source,event_description,timestamp,entity,location',
      'Witness_01,Observed white van idling with headlights off near loading lane,2026-12-20 20:25:00,Vehicle_01,Loading Bay',
      'Witness_01,Heard metallic clatter inside north bay (exact time not recalled),,Loading Bay,Loading Bay',
      'Witness_01,Van departed eastbound onto Harbor Avenue,2026-12-20 20:36:00,Vehicle_01,Harbor Avenue',
      'Witness_01,Noticed patrol cruiser arriving at gate,2026-12-20 20:42:00,Main Entrance,Main Entrance',
    ].join('\n'),
  },
];
