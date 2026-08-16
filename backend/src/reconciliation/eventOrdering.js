/**
 * Canonical replay order for stored events.
 *
 * Reconciliation is only deterministic if every consumer agrees on one total
 * order. That order is:
 *
 *   1. timestamp ascending  (as an absolute instant, not a wall-clock string)
 *   2. eventId ascending    (deterministic tie-break; eventIds are unique)
 *
 * Two traps this module exists to avoid:
 *
 * - Comparing ISO strings lexicographically. "2026-08-17T00:30:00+05:30" sorts
 *   after "2026-08-16T23:00:00Z" as text, but it is the *earlier* instant
 *   (19:00Z the previous day). Midnight and timezone-offset events only order
 *   correctly once both sides are reduced to epoch milliseconds.
 *
 * - Relying on Array.prototype.sort stability. We don't: eventId is unique, so
 *   the comparator below is a strict total order and stability is irrelevant.
 */

/**
 * Reduces any accepted timestamp representation to epoch milliseconds.
 * Stored events carry a Date (Mongoose casts it); raw submissions carry an ISO
 * string. Both must land on the same number.
 */
export function toEpochMs(timestamp) {
  if (timestamp instanceof Date) {
    const ms = timestamp.getTime();
    if (Number.isNaN(ms)) {
      throw invalidTimestamp(timestamp);
    }
    return ms;
  }

  if (typeof timestamp === 'number' && Number.isFinite(timestamp)) {
    return timestamp;
  }

  if (typeof timestamp === 'string') {
    const ms = Date.parse(timestamp);
    if (Number.isNaN(ms)) {
      throw invalidTimestamp(timestamp);
    }
    return ms;
  }

  throw invalidTimestamp(timestamp);
}

function invalidTimestamp(value) {
  const error = new Error(
    `Cannot order events: ${JSON.stringify(value) ?? String(value)} is not a usable timestamp.`,
  );
  error.code = 'INVALID_EVENT_TIMESTAMP';
  return error;
}

/**
 * Normalizes a timestamp to an ISO string for state output, so replaying the
 * same events always produces byte-identical state regardless of whether the
 * input carried Dates or strings.
 */
export function toIsoString(timestamp) {
  return new Date(toEpochMs(timestamp)).toISOString();
}

/**
 * Code-unit comparison, deliberately not localeCompare: ICU collation differs
 * between Node builds and locales, which would make replay non-deterministic
 * across machines.
 */
export function compareEventIds(a, b) {
  const left = String(a);
  const right = String(b);
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * The total order. Negative means `a` replays before `b`.
 */
export function compareEvents(a, b) {
  const at = toEpochMs(a.timestamp);
  const bt = toEpochMs(b.timestamp);
  if (at !== bt) return at < bt ? -1 : 1;
  return compareEventIds(a.eventId, b.eventId);
}

/**
 * Returns a new array in canonical order. Never mutates the input — callers
 * often hold the raw arrival sequence and still need it for late detection.
 */
export function orderEvents(events) {
  assertEventArray(events);
  return [...events].sort(compareEvents);
}

/**
 * True when the input already happens to be in canonical order.
 */
export function isOrdered(events) {
  assertEventArray(events);
  for (let i = 1; i < events.length; i += 1) {
    if (compareEvents(events[i - 1], events[i]) > 0) return false;
  }
  return true;
}

/**
 * Events that arrived late: an event whose timestamp precedes one already seen
 * earlier in the arrival sequence. This is the only ordering fact that depends
 * on arrival order rather than on the events themselves, which is why it is
 * computed against the raw input before sorting.
 */
export function findLateArrivals(events) {
  assertEventArray(events);

  const late = [];
  let highWaterMark = -Infinity;

  for (const event of events) {
    const ms = toEpochMs(event.timestamp);
    if (ms < highWaterMark) {
      late.push(event);
    } else {
      highWaterMark = ms;
    }
  }

  return late;
}

function assertEventArray(events) {
  if (!Array.isArray(events)) {
    const error = new Error('Events must be provided as an array.');
    error.code = 'INVALID_EVENT_LIST';
    throw error;
  }
}
