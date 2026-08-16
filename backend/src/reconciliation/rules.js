import { compareEvents, toEpochMs } from './eventOrdering.js';

/**
 * The reconciliation rule set, kept in one place because both the engine (which
 * applies rules) and the conflict detector (which reports them) must agree.
 *
 * Authority: system > user > ai.
 *
 * A system event reflects what the running system actually did — a deployment,
 * an API change, a merge — so it outranks a human's drawing, which in turn
 * outranks an AI's. Authority is checked before time: "latest wins" only
 * settles a tie between edits of equal authority.
 */
export const SOURCE_PRIORITY = Object.freeze({
  system: 3,
  user: 2,
  ai: 1,
});

/**
 * Event types that change the diagram. `ai_explanation` is deliberately absent:
 * an explanation describes the diagram, it never redraws it.
 */
export const DIAGRAM_CHANGING_EVENT_TYPES = Object.freeze(['diagram_edit', 'system_event']);

export const EXPLANATION_STATUS = Object.freeze({
  NONE: 'none',
  CURRENT: 'current',
  STALE: 'stale',
});

/**
 * How a diagram change was resolved against the change already in state.
 */
export const RESOLUTIONS = Object.freeze({
  FIRST_CHANGE: 'first_change',
  HIGHER_AUTHORITY_APPLIED: 'higher_authority_applied',
  LOWER_AUTHORITY_REJECTED: 'lower_authority_rejected',
  LATEST_TIMESTAMP_APPLIED: 'latest_timestamp_applied',
  EVENT_ID_ORDER_APPLIED: 'event_id_order_applied',
  SUPERSEDED_BY_LATER_EVENT: 'superseded_by_later_event',
});

/**
 * What the engine did with an event. Every processed event gets exactly one of
 * these, which is what makes the audit trail complete rather than a log of
 * interesting moments only.
 *
 *   applied  — the event changed the state
 *   rejected — the event was a real diagram change that lost to another change
 *   ignored  — the event never competed (a duplicate, or a type with no effect)
 */
export const DECISIONS = Object.freeze({
  APPLIED: 'applied',
  REJECTED: 'rejected',
  IGNORED: 'ignored',
});

/**
 * Reasons that are not diagram-change resolutions, so they have no place in
 * RESOLUTIONS but still need to be recorded.
 */
export const DECISION_REASONS = Object.freeze({
  DUPLICATE_EVENT: 'duplicate_event',
  EXPLANATION_APPLIED: 'explanation_applied',
  UNSUPPORTED_EVENT_TYPE: 'unsupported_event_type',
});

export function priorityOf(source) {
  const priority = SOURCE_PRIORITY[source];
  if (priority === undefined) {
    const error = new Error(`Unknown event source: ${JSON.stringify(source)}`);
    error.code = 'UNKNOWN_EVENT_SOURCE';
    throw error;
  }
  return priority;
}

export function changesDiagram(event) {
  return DIAGRAM_CHANGING_EVENT_TYPES.includes(event?.eventType);
}

export function isExplanation(event) {
  return event?.eventType === 'ai_explanation';
}

/**
 * Decides whether an incoming diagram change replaces the one currently in
 * state, and says why.
 *
 * @param {{source: string, timestamp: *, eventId: string}|null} current
 *   The change that currently defines the diagram, or null if there is none.
 * @param {{source: string, timestamp: *, eventId: string}} incoming
 * @returns {{winner: 'incoming'|'current', reason: string, concurrent: boolean}}
 */
export function resolveDiagramChange(current, incoming) {
  if (!current) {
    return { winner: 'incoming', reason: RESOLUTIONS.FIRST_CHANGE, concurrent: false };
  }

  const concurrent = toEpochMs(current.timestamp) === toEpochMs(incoming.timestamp);
  const authorityGap = priorityOf(incoming.source) - priorityOf(current.source);

  // Authority first: a system change overrides user and AI changes outright,
  // and a lower-authority change never overwrites a higher-authority one.
  if (authorityGap > 0) {
    return { winner: 'incoming', reason: RESOLUTIONS.HIGHER_AUTHORITY_APPLIED, concurrent };
  }
  if (authorityGap < 0) {
    return { winner: 'current', reason: RESOLUTIONS.LOWER_AUTHORITY_REJECTED, concurrent };
  }

  // Equal authority: the later event wins. Because the engine replays in
  // canonical order, `incoming` is normally already the later one; the
  // comparison is kept explicit so the rule holds even if a caller applies
  // events itself.
  const order = compareEvents(current, incoming);
  if (order < 0) {
    return {
      winner: 'incoming',
      reason: concurrent ? RESOLUTIONS.EVENT_ID_ORDER_APPLIED : RESOLUTIONS.LATEST_TIMESTAMP_APPLIED,
      concurrent,
    };
  }

  return { winner: 'current', reason: RESOLUTIONS.SUPERSEDED_BY_LATER_EVENT, concurrent };
}
