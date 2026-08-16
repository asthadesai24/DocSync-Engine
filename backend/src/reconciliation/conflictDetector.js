import { EXPLANATION_STATUS, RESOLUTIONS, changesDiagram, resolveDiagramChange } from './rules.js';
import { toIsoString } from './eventOrdering.js';
import { diagramProvenance } from './stateManager.js';

/**
 * Conflict detection. These functions only observe and describe — they never
 * change state. The engine decides what to do; this module records what happened
 * and why, which is what a later audit phase will read.
 */
export const CONFLICT_TYPES = Object.freeze({
  DUPLICATE_EVENT: 'duplicate_event',
  CONFLICTING_EDIT: 'conflicting_edit',
  STALE_EXPLANATION: 'stale_explanation',
  LATE_EVENT: 'late_event',
});

function conflict(type, event, fields) {
  return Object.freeze({
    type,
    eventId: event.eventId,
    diagramId: event.diagramId ?? null,
    eventType: event.eventType,
    source: event.source,
    timestamp: toIsoString(event.timestamp),
    ...fields,
  });
}

/**
 * A repeated eventId. The event store's unique index prevents duplicates at
 * ingest, but the engine must also be safe when handed an arbitrary array —
 * a replay that concatenates two overlapping ranges, for instance.
 */
export function detectDuplicate(event, seenEventIds) {
  if (!seenEventIds.has(event.eventId)) return null;

  return conflict(CONFLICT_TYPES.DUPLICATE_EVENT, event, {
    resolution: 'ignored',
    detail: `Event ${event.eventId} was already processed; the repeat was ignored.`,
  });
}

/**
 * An event that arrived after one with a later timestamp. Ordering already
 * corrects for it, so this is reported rather than resolved: the reconciled
 * state is the same either way, but the fact that history was rewritten
 * out-of-band is worth surfacing.
 */
export function detectLateEvent(event, lateEventIds) {
  if (!lateEventIds.has(event.eventId)) return null;

  return conflict(CONFLICT_TYPES.LATE_EVENT, event, {
    resolution: 'reordered',
    detail:
      `Event ${event.eventId} arrived after an event with a later timestamp; ` +
      'it was replayed in canonical order.',
  });
}

/**
 * Two diagram changes competing over the same diagram.
 *
 * What counts as a conflict:
 *   - the two changes carry different authority (system/user/ai), so priority
 *     rather than time decided the winner; or
 *   - they share a timestamp, so they are concurrent and only eventId order
 *     separates them.
 *
 * What does not: an ordinary later edit from the same authority. That is a
 * sequential revision, not a conflict.
 *
 * @param resolution optional pre-computed decision, so the engine does not have
 *   to resolve twice; omitted when calling this detector standalone.
 */
export function detectEditConflict(state, event, resolution) {
  if (!changesDiagram(event)) return null;

  const current = state.diagram;
  if (!current) return null;

  const decision = resolution ?? resolveDiagramChange(diagramProvenance(state), event);
  const differentAuthority = current.authority !== event.source;

  if (!differentAuthority && !decision.concurrent) return null;

  const winnerEventId = decision.winner === 'incoming' ? event.eventId : current.updatedBy;
  const loserEventId = decision.winner === 'incoming' ? current.updatedBy : event.eventId;

  return conflict(CONFLICT_TYPES.CONFLICTING_EDIT, event, {
    resolution: decision.reason,
    concurrent: decision.concurrent,
    winnerEventId,
    loserEventId,
    incomingAuthority: event.source,
    currentAuthority: current.authority,
    applied: decision.winner === 'incoming',
    detail: describeEditConflict(decision, event, current, winnerEventId),
  });
}

function describeEditConflict(decision, event, current, winnerEventId) {
  switch (decision.reason) {
    case RESOLUTIONS.HIGHER_AUTHORITY_APPLIED:
      return `${event.source} change ${event.eventId} overrides the ${current.authority} change ${current.updatedBy}.`;
    case RESOLUTIONS.LOWER_AUTHORITY_REJECTED:
      return `${event.source} change ${event.eventId} was rejected; the ${current.authority} change ${current.updatedBy} holds.`;
    case RESOLUTIONS.EVENT_ID_ORDER_APPLIED:
      return `Concurrent ${event.source} changes at the same timestamp; eventId order applied ${winnerEventId} last.`;
    case RESOLUTIONS.SUPERSEDED_BY_LATER_EVENT:
      return `Change ${event.eventId} is older than the change already in state and was not applied.`;
    default:
      return `Change ${event.eventId} resolved as ${decision.reason}.`;
  }
}

/**
 * An explanation that is about to describe a diagram that no longer exists.
 *
 * Called before a diagram change is applied: if a current explanation was
 * generated for the version being replaced, it becomes stale.
 */
export function detectStaleExplanation(state, event) {
  if (!changesDiagram(event)) return null;
  if (state.explanationStatus !== EXPLANATION_STATUS.CURRENT) return null;

  return conflict(CONFLICT_TYPES.STALE_EXPLANATION, event, {
    resolution: 'explanation_marked_stale',
    explanationVersion: state.explanationVersion,
    generatedFromDiagramVersion: state.generatedFromDiagramVersion,
    newDiagramVersion: state.diagramVersion + 1,
    detail:
      `Explanation v${state.explanationVersion} was generated for diagram version ` +
      `${state.generatedFromDiagramVersion}; ${event.eventId} moves the diagram to ` +
      `version ${state.diagramVersion + 1}, so the explanation is stale.`,
  });
}

/**
 * Duplicate eventIds present in a batch, independent of replay. Useful for
 * validating an input set before reconciling it.
 */
export function findDuplicateEventIds(events) {
  const seen = new Set();
  const duplicates = new Set();

  for (const event of events) {
    if (seen.has(event.eventId)) {
      duplicates.add(event.eventId);
    } else {
      seen.add(event.eventId);
    }
  }

  return [...duplicates];
}
