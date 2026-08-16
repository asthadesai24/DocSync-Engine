import { toIsoString } from './eventOrdering.js';
import { EXPLANATION_STATUS } from './rules.js';

/**
 * The reconciled documentation state for one diagram.
 *
 * Every function here is pure: it returns a new frozen state rather than
 * mutating the one passed in. That is what makes replay safe — the engine can
 * fold a thousand events without any chance of an earlier state being altered
 * behind its back, and a caller can hold on to an intermediate state.
 *
 * Shape:
 *   diagramId                    which diagram this state describes
 *   diagram                      the reconciled diagram, or null before any change
 *   diagramVersion               increments once per *applied* diagram change
 *   explanation                  latest AI explanation text, or null
 *   explanationVersion           increments once per applied explanation
 *   explanationStatus            none | current | stale
 *   generatedFromDiagramVersion  diagramVersion the explanation was written for
 *   lastProcessedEvent           summary of the last event the engine processed
 */

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Events may arrive as stored documents (fields normalized, original body in
 * `payload`) or as raw submissions. Reading through this helper lets the engine
 * work with either without the caller having to convert first.
 */
function bodyOf(event) {
  return isPlainObject(event?.payload) ? event.payload : event ?? {};
}

export function createInitialState(diagramId) {
  return Object.freeze({
    diagramId: diagramId ?? null,
    diagram: null,
    diagramVersion: 0,
    explanation: null,
    explanationVersion: 0,
    explanationStatus: EXPLANATION_STATUS.NONE,
    generatedFromDiagramVersion: null,
    lastProcessedEvent: null,
  });
}

/**
 * Applies a diagram-changing event (`diagram_edit` or `system_event`).
 *
 * A `diagram_edit` carries a replacement `diagram_json`. A `system_event`
 * carries `changes` instead — a deployment does not redraw the diagram, it
 * changes what the diagram ought to say — so it records the change and keeps the
 * existing content while still taking authority and bumping the version.
 *
 * Bumping the version is what invalidates an explanation written for the old
 * one, so staleness is settled here rather than being left to the caller.
 */
export function applyDiagramChange(state, event) {
  const body = bodyOf(event);
  const previous = state.diagram;
  const nextVersion = state.diagramVersion + 1;

  const content =
    event.eventType === 'diagram_edit'
      ? (body.diagram_json ?? null)
      : (previous?.content ?? null);

  const systemChanges =
    event.eventType === 'system_event'
      ? (body.changes ?? null)
      : (previous?.systemChanges ?? null);

  const diagram = Object.freeze({
    content,
    systemChanges,
    // Which source's authority currently defends this diagram. The next
    // change is resolved against it.
    authority: event.source,
    updatedBy: event.eventId,
    updatedAt: toIsoString(event.timestamp),
  });

  return withStaleExplanationCheck(
    {
      ...state,
      diagram,
      diagramVersion: nextVersion,
    },
    nextVersion,
  );
}

/**
 * Marks an existing explanation stale if the diagram has moved past the version
 * it was generated from.
 */
export function withStaleExplanationCheck(state, diagramVersion = state.diagramVersion) {
  const hasExplanation = state.explanationStatus !== EXPLANATION_STATUS.NONE;
  const describesOlderDiagram =
    state.generatedFromDiagramVersion !== null &&
    state.generatedFromDiagramVersion < diagramVersion;

  if (!hasExplanation || !describesOlderDiagram) {
    return Object.freeze({ ...state });
  }

  return Object.freeze({
    ...state,
    explanationStatus: EXPLANATION_STATUS.STALE,
  });
}

/**
 * Applies an `ai_explanation`.
 *
 * Note what is absent: `diagram` and `diagramVersion` are never touched. The
 * rule "an AI explanation never directly changes the diagram" is enforced by
 * this function's structure, not by a check that could be forgotten.
 */
export function applyExplanation(state, event) {
  const body = bodyOf(event);

  return Object.freeze({
    ...state,
    explanation: body.explanation_text ?? null,
    explanationVersion: state.explanationVersion + 1,
    explanationStatus: EXPLANATION_STATUS.CURRENT,
    generatedFromDiagramVersion: state.diagramVersion,
  });
}

/**
 * Records that an event was processed. Set for every event the engine evaluated,
 * including a change that lost to a higher authority — it was still processed.
 * Duplicates are not recorded, because they are ignored rather than processed.
 */
export function recordProcessedEvent(state, event) {
  return Object.freeze({
    ...state,
    lastProcessedEvent: Object.freeze({
      eventId: event.eventId,
      eventType: event.eventType,
      timestamp: toIsoString(event.timestamp),
      source: event.source,
    }),
  });
}

/**
 * The change currently defending the diagram, expressed in the same shape as an
 * event so the rules can compare the two directly.
 *
 * The state deliberately uses reader-friendly names (`authority`, `updatedBy`,
 * `updatedAt`) rather than `source`/`eventId`/`timestamp`, so this adapter is
 * what keeps the rule layer from having to know about the state layout.
 */
export function diagramProvenance(state) {
  const diagram = state?.diagram;
  if (!diagram) return null;

  return {
    source: diagram.authority,
    eventId: diagram.updatedBy,
    timestamp: diagram.updatedAt,
  };
}

/**
 * The version counters alone. An audit record stores one of these from before
 * the event and one from after, which is the cheapest honest answer to "what
 * did this event move?".
 */
export function versionSnapshot(state) {
  return Object.freeze({
    diagramVersion: state.diagramVersion,
    explanationVersion: state.explanationVersion,
    explanationStatus: state.explanationStatus,
  });
}

/**
 * Fields an audit record reports on, as [label, reader] pairs.
 *
 * `lastProcessedEvent` is deliberately absent: it changes on every single event,
 * so including it would put one meaningless entry in every audit record and bury
 * the changes that matter. `diagramId` is absent because it never changes.
 */
const AUDITED_FIELDS = Object.freeze([
  ['diagramVersion', (s) => s.diagramVersion],
  ['diagram.content', (s) => s.diagram?.content ?? null],
  ['diagram.systemChanges', (s) => s.diagram?.systemChanges ?? null],
  ['diagram.authority', (s) => s.diagram?.authority ?? null],
  ['explanation', (s) => s.explanation],
  ['explanationVersion', (s) => s.explanationVersion],
  ['explanationStatus', (s) => s.explanationStatus],
  ['generatedFromDiagramVersion', (s) => s.generatedFromDiagramVersion],
]);

/**
 * Field-level diff between two states, as [{field, from, to}].
 *
 * Compared by JSON serialization rather than reference, because `diagram.content`
 * is a nested object that is rebuilt on every change — reference equality would
 * report a change on every event even when the content is identical.
 *
 * An empty array is a meaningful result: it means the event was processed and
 * moved nothing, which is exactly what a rejected or duplicate event looks like.
 */
export function diffStates(before, after) {
  const changes = [];

  for (const [field, read] of AUDITED_FIELDS) {
    const from = read(before) ?? null;
    const to = read(after) ?? null;

    if (JSON.stringify(from) !== JSON.stringify(to)) {
      changes.push(Object.freeze({ field, from, to }));
    }
  }

  return Object.freeze(changes);
}

export { bodyOf };
