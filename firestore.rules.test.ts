/**
 * CaseTrace Firestore Rules Verification Spec (Dirty Dozen)
 * Documents the expected PERMISSION_DENIED outcomes for adversarial payloads.
 * Run with @firebase/rules-unit-testing against the Firestore emulator if installed.
 */

export const DIRTY_DOZEN_EXPECTATIONS = [
  { id: 1, name: 'Identity Spoofing on Case Create', operation: 'create /cases/CT-SPOOF-1', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Shadow Ghost Field on Case Update', operation: 'update /cases/CT-1 (+isVerified)', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'ID Poisoning (>64 chars or symbols)', operation: 'get /cases/bad$id', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Email Spoofing (email_verified=false)', operation: 'create /cases/CT-UNVERIFIED', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Blanket List Query without ownerId', operation: 'list /cases', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Audit Log Tampering (Update)', operation: 'update /auditLogs/log1', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Audit Log Erasure (Delete)', operation: 'delete /auditLogs/log1', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Raw Evidence Event Modification', operation: 'update /cases/CT-1/events/evt1', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Value Poisoning on Flag Review', operation: 'update /cases/CT-1/flags/f1 (reviewStatus: GUILTY)', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Non-Server Timestamp Forgery', operation: 'create /cases/CT-1 (createdAt: 2020-01-01)', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Deleting a Real User Case', operation: 'delete /cases/CT-REAL-1 (isDemo: false)', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Unbounded Array Injection on Flag', operation: 'create /cases/CT-1/flags/f2 (50 event IDs)', expected: 'PERMISSION_DENIED' },
] as const;
