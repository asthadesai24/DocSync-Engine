import AuditRecord, { toAuditSummary } from '../models/AuditRecord.js';
import { isDatabaseConnected } from '../config/database.js';

/**
 * Persistence for the audit trail. Every decision the reconciliation engine
 * makes becomes an immutable record here.
 *
 * This module only writes and reads audit records. Running the engine and
 * assembling the reconciled view is reconciliationService's job — keeping them
 * apart means the audit trail cannot accidentally become the thing that decides
 * what the state is.
 */

function assertDatabaseReady() {
  if (isDatabaseConnected()) return;

  const error = new Error('The audit store is unavailable. MongoDB is not connected.');
  error.status = 503;
  error.code = 'DATABASE_UNAVAILABLE';
  error.expose = true;
  throw error;
}

/**
 * The audit id for an event's decision.
 *
 * Derived from the eventId rather than random, which is what makes recording
 * idempotent: replaying a diagram's history re-derives the same ids, the unique
 * index refuses them, and no duplicate records accumulate.
 *
 * Revision 1 gets the bare id so the common case reads cleanly, and later
 * revisions suffix it.
 *
 * Do NOT order revisions by auditId. The suffix is decimal and unpadded, so
 * "aud-x-r10" sorts before "aud-x-r2" and the sequence breaks at the tenth
 * revision. Ordering and "which revision is newest" both read the numeric
 * `revision` field instead.
 */
export function auditIdFor(eventId, revision = 1) {
  return revision <= 1 ? `aud-${eventId}` : `aud-${eventId}-r${revision}`;
}

/**
 * Turns engine decisions into records ready for insertion. Pure — no database,
 * no clock beyond the model's own `recordedAt` default.
 */
export function buildAuditRecords(diagramId, decisions) {
  return decisions.map((decision) => ({
    auditId: auditIdFor(decision.eventId),
    eventId: decision.eventId,
    diagramId: decision.diagramId ?? diagramId,
    timestamp: new Date(decision.timestamp),
    decision: decision.decision,
    reason: decision.reason,
    conflicts: [...decision.conflicts],
    previousVersion: { ...decision.previousVersion },
    resultingVersion: { ...decision.resultingVersion },
    stateChanges: decision.stateChanges.map((change) => ({ ...change })),
    revision: 1,
  }));
}

/**
 * A canonical fingerprint of what a record says the engine decided.
 *
 * Built field by field, in a fixed order, rather than by stringifying whole
 * objects: one side of the comparison has been through MongoDB and the other has
 * not, and relying on two documents serializing their keys in the same order is
 * the kind of assumption that fails quietly and produces a duplicate revision on
 * every single write.
 *
 * Values inside stateChanges are left out — a change in content always moves a
 * version counter too, so `resultingVersion` already covers it.
 */
function signatureOf(record) {
  const version = record.resultingVersion ?? {};

  return JSON.stringify([
    record.decision,
    record.reason,
    version.diagramVersion ?? null,
    version.explanationVersion ?? null,
    version.explanationStatus ?? null,
    (record.stateChanges ?? []).map((change) => change.field),
    (record.conflicts ?? []).map((conflict) => [conflict.type, conflict.resolution ?? null]),
  ]);
}

function isDuplicateKeyError(err) {
  if (err?.code === 11000) return true;
  const writeErrors = err?.writeErrors;
  if (!Array.isArray(writeErrors) || writeErrors.length === 0) return false;
  return writeErrors.every((e) => (e?.err?.code ?? e?.code) === 11000);
}

/**
 * Writes an audit record for every decision that is not already recorded.
 *
 * Called with a full replay, so it doubles as a backfill: events ingested before
 * the audit trail existed get records the next time their diagram is reconciled.
 *
 * Three outcomes per decision:
 *   - no record yet          -> write revision 1
 *   - record matches         -> skip, nothing new happened
 *   - record disagrees       -> write the next revision
 *
 * The third case is the one that matters. A late-arriving edit can change how an
 * earlier event was resolved, and the earlier record is immutable, so the change
 * is recorded by appending rather than by rewriting. Nothing already written is
 * ever altered — the trail shows both what was decided then and what is decided
 * now.
 *
 * @returns {Promise<{created: number, skipped: number, revised: number}>}
 */
export async function recordDecisions(diagramId, decisions) {
  assertDatabaseReady();

  if (!Array.isArray(decisions) || decisions.length === 0) {
    return { created: 0, skipped: 0, revised: 0 };
  }

  // One query rather than one per decision: the diagramId index covers it.
  const existing = await AuditRecord.find({ diagramId })
    .sort({ timestamp: 1, auditId: 1 })
    .lean();

  // "Newest revision" is decided by the numeric revision field, not by where a
  // record landed in the sort. auditId's suffix is unpadded, so from the tenth
  // revision on it sorts out of sequence and the last row is not the newest —
  // which would compare each candidate against a stale record, find a difference
  // every time, and append a fresh revision on every reconcile forever.
  const latestByEvent = new Map();
  const revisionsByEvent = new Map();
  for (const record of existing) {
    const revision = record.revision ?? 1;
    if (revision < (revisionsByEvent.get(record.eventId) ?? 0)) continue;
    revisionsByEvent.set(record.eventId, revision);
    latestByEvent.set(record.eventId, record);
  }

  const pending = [];
  let revised = 0;

  for (const candidate of buildAuditRecords(diagramId, decisions)) {
    const prior = latestByEvent.get(candidate.eventId);

    if (!prior) {
      pending.push(candidate);
      continue;
    }

    if (signatureOf(prior) === signatureOf(candidate)) continue;

    const revision = (revisionsByEvent.get(candidate.eventId) ?? 1) + 1;
    pending.push({
      ...candidate,
      auditId: auditIdFor(candidate.eventId, revision),
      revision,
    });
    revised += 1;
  }

  const skipped = decisions.length - pending.length;
  if (pending.length === 0) {
    return { created: 0, skipped, revised: 0 };
  }

  try {
    const inserted = await AuditRecord.insertMany(pending, { ordered: false });
    return { created: inserted.length, skipped, revised };
  } catch (err) {
    // Two concurrent submissions can reconcile the same diagram at once and race
    // to write the same auditId. The loser's rows are already there, which is
    // the desired end state, so a pure duplicate-key failure is not an error.
    if (!isDuplicateKeyError(err)) throw err;

    const created = err.insertedDocs?.length ?? 0;
    return { created, skipped: decisions.length - created, revised };
  }
}

/**
 * One diagram's audit trail, ordered by the triggering event's timestamp ASC.
 *
 * eventId then revision break ties, so events sharing a timestamp read in the
 * same order the engine replayed them and an event's revisions stay in numeric
 * sequence. Sorting on revision rather than auditId is what keeps r10 from
 * landing between r1 and r2.
 *
 * Only the diagramId prefix of the index serves this, leaving the sort in memory.
 * One diagram's trail is small enough that that is cheaper than carrying another
 * index for it.
 */
export async function getAuditHistory(diagramId) {
  assertDatabaseReady();

  const docs = await AuditRecord.find({ diagramId })
    .sort({ timestamp: 1, eventId: 1, revision: 1 })
    .lean();

  return docs.map(toAuditSummary);
}
