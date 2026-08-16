import { requestJson } from './apiClient.js';

/**
 * All reconciliation API access for the dashboard. Components import from here
 * rather than calling fetch themselves.
 */

/**
 * GET /reconciliation/:diagramId — { diagramId, currentState, history }.
 * An unknown diagram is not an error: the backend returns an empty state and an
 * empty history.
 */
export function fetchReconciliation(diagramId, options = {}) {
  return requestJson(`/reconciliation/${encodeURIComponent(diagramId)}`, options);
}

/**
 * GET /events/:diagramId — { count, events } for that diagram.
 */
export function fetchDiagramEvents(diagramId, options = {}) {
  return requestJson(`/events/${encodeURIComponent(diagramId)}`, options);
}

/**
 * Everything the dashboard renders, in one call.
 *
 * The history table shows each decision's event type and source, and an audit
 * record does not carry them — Phase 4 records the decision, not a copy of the
 * event. Reading the events alongside the trail and joining on eventId keeps
 * that a display concern instead of a reason to duplicate event fields into the
 * audit store.
 *
 * The events request is allowed to fail on its own: those two columns are the
 * only thing that depends on it, so losing them must not take down the view.
 */
export async function fetchDashboardData(diagramId, options = {}) {
  const [reconciliation, events] = await Promise.all([
    fetchReconciliation(diagramId, options),
    fetchDiagramEvents(diagramId, options).catch(() => null),
  ]);

  const eventsById = new Map(
    (events?.events ?? []).map((event) => [event.eventId, event]),
  );

  return {
    diagramId: reconciliation?.diagramId ?? diagramId,
    currentState: reconciliation?.currentState ?? null,
    history: (reconciliation?.history ?? []).map((record) => ({
      ...record,
      eventType: eventsById.get(record.eventId)?.eventType ?? null,
      source: eventsById.get(record.eventId)?.source ?? null,
    })),
    eventCount: events?.count ?? null,
  };
}
