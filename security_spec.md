# CaseTrace Security Specification

## 1. Data Invariants
1. Every case belongs to a single verified `ownerId` (`request.auth.uid`). No cross-user read, list, update, or delete is permitted.
2. Every subcollection document (`evidence`, `chunks`, `events`, `annotations`, `flags`) derives access from its parent `/cases/{caseId}` document's `ownerId` via `get()` (Master Gate) AND enforces `ownerId == request.auth.uid` on `resource.data` for `list` queries.
3. Raw evidence bytes (`chunks`) and raw extracted event observations (`events`) are immutable once created (`allow update: if false`), except deletion strictly when `existing().isDemo == true`.
4. Audit logs (`/auditLogs/{logId}`) are strictly append-only (`allow update, delete: if false`) so ordinary users cannot silently edit or erase history.
5. `caseId`, `ownerId`, `evidenceId`, `eventId`, `annotationId`, `flagId`, `logId`, and `createdAt` are immutable; server timestamps (`request.time`) are enforced on create/update.
6. Only demo cases and demo-flagged subcollection records (`isDemo == true`) may be deleted through the client SDK. Real user-created cases are archived rather than erased.
7. Every string, list, and integer field is strictly bounded in size and type-checked inside standalone `isValid[Entity]` helpers used on both `create` and `update`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Identity Spoofing on Case Create**: `{ "caseId": "CT-SPOOF-1", "ownerId": "other-user-uid", ... }` → DENIED.
2. **Shadow Ghost Field on Case Update**: `{ ..., "isVerified": true }` → DENIED (`hasOnly` / strict schema).
3. **ID Poisoning**: Document path `/cases/<200-char junk string!@#$>` → DENIED (`isValidId`).
4. **Email Spoofing**: Token has matching email with `email_verified: false` → DENIED (`isVerifiedUser()`).
5. **Blanket List Query**: Querying `/cases` without `where('ownerId', '==', request.auth.uid)` → DENIED.
6. **Audit Log Tampering (Update)**: Updating `/auditLogs/{logId}` `summary` → DENIED (`allow update: if false`).
7. **Audit Log Erasure (Delete)**: Deleting `/auditLogs/{logId}` → DENIED (`allow delete: if false`).
8. **Raw Evidence Event Modification**: Updating `/cases/{caseId}/events/{eventId}` `rawTimestamp` → DENIED (`allow update: if false`).
9. **Value Poisoning on Flag Review**: Updating `reviewStatus` to `"GUILTY"` or 1MB string → DENIED (`isValidCorrelationFlag`).
10. **Non-Server Timestamp Forgery**: Creating a case with client-supplied `createdAt` in the past → DENIED (`createdAt == request.time`).
11. **Deleting a Real User Case**: Deleting `/cases/{caseId}` where `isDemo == false` → DENIED.
12. **Unbounded Array Injection**: Creating a `CorrelationFlag` with 50 `relatedEventIds` → DENIED (`size() <= 20`).
