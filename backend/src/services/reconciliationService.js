import { getEventsForReconciliation } from './eventService.js';
import { auditIdFor, getAuditHistory, recordDecisions } from './auditService.js';
import { reconcile } from '../reconciliation/engine.js';

/**
 * Ties the Phase 3 engine to the database and the audit trail.
 *
 * The reconciled state is never stored — it is recomputed from the event store
 * on every read. That is deliberate: the events are the only source of truth, so
 * there is no cached projection that can drift out of sync with them, and no
 * migration to run when a rule changes. The audit trail, by contrast, *is*
 * stored, because "what we decided at the time" is not recoverable by replay
 * once the rules change.
 */

/**
 * Replays a diagram's events and records any decision that is not already in the
 * audit trail.
 *
 * Reconciles the full history rather than folding the new event onto a cached
 * state. A late-arriving event has to be able to change where it sits in the
 * order — and which earlier decisions it invalidates — and a full replay is the
 * only way that stays correct.
 *
 * @returns {Promise<{result: object, created: number, skipped: number, revised: number}>}
 */
export async function reconcileAndAudit(diagramId) {
  const events = await getEventsForReconciliation(diagramId);
  const result = reconcile(events, { diagramId });
  const { created, skipped, revised } = await recordDecisions(diagramId, result.decisions);

  return { result, created, skipped, revised };
}

/**
 * The reconciliation summary returned by POST /events: what the submitted event
 * decided, and the state it left behind.
 */
export async function reconcileAfterIngest(diagramId, eventId) {
  const { result, created, revised } = await reconcileAndAudit(diagramId);
  const decision = result.decisions.find((entry) => entry.eventId === eventId) ?? null;

  return {
    diagramId,
    auditId: auditIdFor(eventId),
    decision: decision?.decision ?? null,
    reason: decision?.reason ?? null,
    conflicts: decision?.conflicts ?? [],
    stateChanges: decision?.stateChanges ?? [],
    auditRecordsCreated: created,
    // Non-zero when this event's arrival changed how an earlier event had been
    // resolved — the visible signal that history was reordered.
    auditRecordsRevised: revised,
    currentState: result.state,
  };
}

/**
 * The GET /reconciliation/:diagramId view.
 *
 * Read-only by design: it replays events to produce `currentState` but writes no
 * audit records, because a GET that mutates is a trap for anything that caches
 * or retries. Records are written on ingest, and a full replay there backfills
 * any that are missing.
 *
 * An unknown diagram is not an error — it returns the empty initial state and an
 * empty history, matching how GET /events/:diagramId reports no events.
 */
export async function getReconciliation(diagramId) {
  const events = await getEventsForReconciliation(diagramId);
  const result = reconcile(events, { diagramId });
  const history = await getAuditHistory(diagramId);

  return {
    diagramId,
    currentState: result.state,
    history,
  };
}
