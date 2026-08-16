import Event from '../models/Event.js';
import { isDatabaseConnected } from '../config/database.js';
import { validateEvent } from '../validators/eventValidator.js';

/**
 * Raised when the submitted event fails validation. Carries every problem found
 * so the client can fix them in one pass.
 */
export class EventValidationError extends Error {
  constructor(errors) {
    super('Invalid event');
    this.name = 'EventValidationError';
    this.details = errors;
  }
}

function assertDatabaseReady() {
  if (isDatabaseConnected()) return;

  const error = new Error('The event store is unavailable. MongoDB is not connected.');
  error.status = 503;
  error.code = 'DATABASE_UNAVAILABLE';
  error.expose = true;
  throw error;
}

/**
 * API-safe view of a stored event. Deliberately omits _id and payload so no
 * driver internals or raw submissions leak into responses.
 */
function toSummary(doc) {
  return {
    eventId: doc.eventId,
    eventType: doc.eventType,
    diagramId: doc.diagramId,
    timestamp: new Date(doc.timestamp).toISOString(),
    source: doc.source,
  };
}

/**
 * Validates, normalizes, and appends an event.
 *
 * Idempotent by eventId: a repeat submission is reported as a duplicate and
 * never inserted twice. The pre-check handles the common case; catching the
 * unique-index violation handles two concurrent submissions of the same id.
 *
 * @returns {Promise<{duplicate: boolean, event: object}>}
 */
export async function ingestEvent(rawEvent) {
  const { valid, errors, event } = validateEvent(rawEvent);
  if (!valid) {
    throw new EventValidationError(errors);
  }

  assertDatabaseReady();

  const existing = await Event.findOne({ eventId: event.eventId }).lean();
  if (existing) {
    return { duplicate: true, event: toSummary(existing) };
  }

  try {
    const created = await Event.create(event);
    return { duplicate: false, event: created.toSummary() };
  } catch (err) {
    if (err?.code === 11000) {
      const stored = await Event.findOne({ eventId: event.eventId }).lean();
      return { duplicate: true, event: stored ? toSummary(stored) : toSummary(event) };
    }
    throw err;
  }
}

/**
 * Full history for one diagram in replay order (timestamp, then eventId as a
 * deterministic tie-break). Reconciliation will consume this in a later phase.
 */
export async function getEventsForDiagram(diagramId) {
  assertDatabaseReady();

  const docs = await Event.find({ diagramId })
    .sort({ timestamp: 1, eventId: 1 })
    .lean();

  return docs.map(toSummary);
}

/**
 * Full events for one diagram, in replay order, with `payload` kept.
 *
 * Separate from getEventsForDiagram because that one is an API projection: it
 * drops `payload` so raw submissions never reach a client. The reconciliation
 * engine needs the payload — diagram_json, explanation_text, changes — to
 * rebuild state, so it reads through here instead. Internal use only; nothing
 * routes to it.
 */
export async function getEventsForReconciliation(diagramId) {
  assertDatabaseReady();

  return Event.find({ diagramId })
    .select('-_id')
    .sort({ timestamp: 1, eventId: 1 })
    .lean();
}

export { toSummary };
