import { findLateArrivals, orderEvents, toIsoString } from './eventOrdering.js';
import {
  DECISIONS,
  DECISION_REASONS,
  changesDiagram,
  isExplanation,
  resolveDiagramChange,
} from './rules.js';
import {
  applyDiagramChange,
  applyExplanation,
  createInitialState,
  diagramProvenance,
  diffStates,
  recordProcessedEvent,
  versionSnapshot,
} from './stateManager.js';
import {
  detectDuplicate,
  detectEditConflict,
  detectLateEvent,
  detectStaleExplanation,
} from './conflictDetector.js';

/**
 * The reconciliation engine: stored events in, current documentation state out.
 *
 *   events -> order -> process -> detect conflict -> apply rule -> update state
 *
 * Deliberately free of Express, Mongoose, and the clock. `reconcile` is a pure
 * function of its input, which buys three things: it can be unit tested without
 * a database, it can be reused by a CLI or a background job, and replaying the
 * same events always yields byte-identical state.
 *
 * There is no `reconciledAt` in the result for exactly that reason — a timestamp
 * would make two replays of identical input differ.
 */

/**
 * @param {object[]} events raw or stored events; order does not matter
 * @param {{diagramId?: string}} [options]
 *   `diagramId` scopes reconciliation to one diagram and filters the input.
 *   Omit it when the input is already a single diagram's history.
 * @returns {Readonly<{
 *   diagramId: string|null,
 *   state: object,
 *   decisions: object[],
 *   conflicts: object[],
 *   appliedEventIds: string[],
 *   ignoredEvents: object[],
 *   orderedEventIds: string[],
 *   eventCount: number
 * }>}
 */
export function reconcile(events, options = {}) {
  if (!Array.isArray(events)) {
    const error = new Error('reconcile() requires an array of events.');
    error.code = 'INVALID_EVENT_LIST';
    throw error;
  }

  const scoped = options.diagramId
    ? events.filter((event) => event.diagramId === options.diagramId)
    : events;

  const diagramId = options.diagramId ?? inferDiagramId(scoped);

  // Late arrival is a fact about the order events *came in*, so it has to be
  // measured against the raw input before that order is thrown away.
  const lateEventIds = new Set(findLateArrivals(scoped).map((event) => event.eventId));

  const ordered = orderEvents(scoped);

  let state = createInitialState(diagramId);
  const decisions = [];
  const conflicts = [];
  const appliedEventIds = [];
  const ignoredEvents = [];
  const seenEventIds = new Set();

  for (const event of ordered) {
    const before = state;
    const outcome = processEvent(before, event, { seenEventIds, lateEventIds });

    state = outcome.state;
    conflicts.push(...outcome.conflicts);

    if (outcome.decision === DECISIONS.APPLIED) {
      appliedEventIds.push(event.eventId);
    } else {
      // A rejected or duplicate event is still reported, never silently dropped.
      ignoredEvents.push(ignored(event, outcome.reason));
    }

    decisions.push(decisionRecord(event, outcome, before, state));
  }

  return Object.freeze({
    diagramId,
    state,
    // One entry per event, in replay order. This is what the audit trail is
    // built from: the aggregate fields below answer "what is true now", and
    // `decisions` answers "how each event got us here".
    decisions: Object.freeze(decisions),
    conflicts: Object.freeze(conflicts),
    appliedEventIds: Object.freeze(appliedEventIds),
    ignoredEvents: Object.freeze(ignoredEvents),
    orderedEventIds: Object.freeze(ordered.map((event) => event.eventId)),
    eventCount: ordered.length,
  });
}

/**
 * Decides one event's fate and returns the state that follows it.
 *
 * Split out of the loop so every path is forced to produce a decision and a
 * reason — the audit trail cannot have holes if there is no way to fall out of
 * this function without naming what happened.
 *
 * `seenEventIds` is mutated here: the duplicate check and the record of having
 * seen an event belong together, and separating them invites the bug where an
 * event is checked but never recorded.
 *
 * @returns {{state: object, decision: string, reason: string, conflicts: object[]}}
 */
function processEvent(state, event, { seenEventIds, lateEventIds }) {
  // --- duplicates are ignored outright, before anything else ---
  const duplicate = detectDuplicate(event, seenEventIds);
  if (duplicate) {
    return {
      state,
      decision: DECISIONS.IGNORED,
      reason: DECISION_REASONS.DUPLICATE_EVENT,
      conflicts: [duplicate],
    };
  }
  seenEventIds.add(event.eventId);

  const conflicts = [];

  // Informational: ordering has already put this event in its correct place.
  const late = detectLateEvent(event, lateEventIds);
  if (late) conflicts.push(late);

  if (changesDiagram(event)) {
    const resolution = resolveDiagramChange(diagramProvenance(state), event);

    const editConflict = detectEditConflict(state, event, resolution);
    if (editConflict) conflicts.push(editConflict);

    if (resolution.winner !== 'incoming') {
      // A lower-authority change loses, but it was still processed.
      return {
        state: recordProcessedEvent(state, event),
        decision: DECISIONS.REJECTED,
        reason: resolution.reason,
        conflicts,
      };
    }

    // Checked before applying, while the outgoing version is still in state.
    const stale = detectStaleExplanation(state, event);
    if (stale) conflicts.push(stale);

    return {
      state: recordProcessedEvent(applyDiagramChange(state, event), event),
      decision: DECISIONS.APPLIED,
      reason: resolution.reason,
      conflicts,
    };
  }

  if (isExplanation(event)) {
    return {
      state: recordProcessedEvent(applyExplanation(state, event), event),
      decision: DECISIONS.APPLIED,
      reason: DECISION_REASONS.EXPLANATION_APPLIED,
      conflicts,
    };
  }

  // Unreachable through the API — the validator allows only three types — but
  // the engine accepts any array, so the branch has to exist.
  return {
    state,
    decision: DECISIONS.IGNORED,
    reason: DECISION_REASONS.UNSUPPORTED_EVENT_TYPE,
    conflicts,
  };
}

/**
 * The auditable record of one decision. Contains no clock reading, so replaying
 * the same events produces the same trace every time; the audit service stamps
 * the wall-clock time when it persists a record.
 */
function decisionRecord(event, outcome, before, after) {
  return Object.freeze({
    eventId: event.eventId,
    eventType: event.eventType,
    diagramId: event.diagramId ?? null,
    source: event.source,
    timestamp: toIsoString(event.timestamp),
    decision: outcome.decision,
    reason: outcome.reason,
    conflicts: Object.freeze([...outcome.conflicts]),
    previousVersion: versionSnapshot(before),
    resultingVersion: versionSnapshot(after),
    stateChanges: diffStates(before, after),
  });
}

/**
 * Reconciles a mixed batch, grouped by diagramId. Each diagram is reconciled
 * independently, so one diagram's conflicts never affect another's state.
 *
 * @returns {Map<string, ReturnType<typeof reconcile>>} keyed by diagramId,
 *   iterated in diagramId order so the result is deterministic.
 */
export function reconcileAll(events) {
  const byDiagram = new Map();

  for (const event of events) {
    const key = event.diagramId;
    if (!byDiagram.has(key)) byDiagram.set(key, []);
    byDiagram.get(key).push(event);
  }

  const results = new Map();
  for (const diagramId of [...byDiagram.keys()].sort()) {
    results.set(diagramId, reconcile(byDiagram.get(diagramId), { diagramId }));
  }

  return results;
}

function ignored(event, reason) {
  return Object.freeze({
    eventId: event.eventId,
    eventType: event.eventType,
    source: event.source,
    reason,
  });
}

function inferDiagramId(events) {
  const ids = new Set(events.map((event) => event.diagramId));

  if (ids.size === 0) return null;
  if (ids.size === 1) return [...ids][0];

  const error = new Error(
    `reconcile() received events for ${ids.size} diagrams. ` +
      'Pass { diagramId } to scope it, or use reconcileAll().',
  );
  error.code = 'MIXED_DIAGRAM_EVENTS';
  throw error;
}
