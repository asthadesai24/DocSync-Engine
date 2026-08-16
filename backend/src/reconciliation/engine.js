import { findLateArrivals, orderEvents } from './eventOrdering.js';
import { changesDiagram, isExplanation, resolveDiagramChange } from './rules.js';
import {
  applyDiagramChange,
  applyExplanation,
  createInitialState,
  diagramProvenance,
  recordProcessedEvent,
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
  const conflicts = [];
  const appliedEventIds = [];
  const ignoredEvents = [];
  const seenEventIds = new Set();

  for (const event of ordered) {
    // --- duplicates are ignored outright, before anything else ---
    const duplicate = detectDuplicate(event, seenEventIds);
    if (duplicate) {
      conflicts.push(duplicate);
      ignoredEvents.push(ignored(event, 'duplicate_event'));
      continue;
    }
    seenEventIds.add(event.eventId);

    // Informational: ordering has already put this event in its correct place.
    const late = detectLateEvent(event, lateEventIds);
    if (late) conflicts.push(late);

    if (changesDiagram(event)) {
      const decision = resolveDiagramChange(diagramProvenance(state), event);

      const editConflict = detectEditConflict(state, event, decision);
      if (editConflict) conflicts.push(editConflict);

      if (decision.winner !== 'incoming') {
        // A lower-authority change loses, but it is still history: recorded as
        // processed and reported, never silently dropped.
        state = recordProcessedEvent(state, event);
        ignoredEvents.push(ignored(event, decision.reason));
        continue;
      }

      // Checked before applying, while the outgoing version is still in state.
      const stale = detectStaleExplanation(state, event);
      if (stale) conflicts.push(stale);

      state = applyDiagramChange(state, event);
      appliedEventIds.push(event.eventId);
    } else if (isExplanation(event)) {
      state = applyExplanation(state, event);
      appliedEventIds.push(event.eventId);
    } else {
      ignoredEvents.push(ignored(event, 'unsupported_event_type'));
      continue;
    }

    state = recordProcessedEvent(state, event);
  }

  return Object.freeze({
    diagramId,
    state,
    conflicts: Object.freeze(conflicts),
    appliedEventIds: Object.freeze(appliedEventIds),
    ignoredEvents: Object.freeze(ignoredEvents),
    orderedEventIds: Object.freeze(ordered.map((event) => event.eventId)),
    eventCount: ordered.length,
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
