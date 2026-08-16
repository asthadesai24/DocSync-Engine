import { EVENT_TYPES, SCHEMA_VERSION } from '../models/Event.js';

/**
 * Which sources each event type accepts. diagram_edit may come from anywhere;
 * the other two are attributable to exactly one producer.
 */
const ALLOWED_SOURCES = Object.freeze({
  diagram_edit: ['user', 'ai', 'system'],
  ai_explanation: ['ai'],
  system_event: ['system'],
});

/**
 * Where each event type carries its diagram reference. Normalizing these into
 * one `diagramId` field is what makes replay queries possible.
 */
const DIAGRAM_ID_FIELD = Object.freeze({
  diagram_edit: 'id',
  ai_explanation: 'diagram_id',
  system_event: 'related_diagram_id',
});

/**
 * A system_event has exactly one legitimate producer, and the documented
 * payload omits `source`. Defaulting keeps that payload valid while an
 * explicitly wrong source is still rejected.
 */
const DEFAULT_SOURCE = Object.freeze({ system_event: 'system' });

const SYSTEM_EVENT_KINDS = Object.freeze(['deployment', 'api_change', 'code_merge']);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})$/;

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * Validates and normalizes one raw event.
 *
 * @returns {{valid: boolean, errors: string[], event: object|null}}
 *   `event` is the document to insert; the original body is kept in `payload`.
 */
export function validateEvent(raw) {
  const errors = [];

  if (!isPlainObject(raw)) {
    return { valid: false, errors: ['Event body must be a JSON object.'], event: null };
  }

  // --- fields common to every event type ---
  if (!isNonEmptyString(raw.eventId)) errors.push('eventId is required');

  if (!isNonEmptyString(raw.eventType)) {
    errors.push('eventType is required');
  } else if (!EVENT_TYPES.includes(raw.eventType)) {
    errors.push(`eventType must be one of: ${EVENT_TYPES.join(', ')}`);
  }

  if (raw.timestamp === undefined || raw.timestamp === null || raw.timestamp === '') {
    errors.push('timestamp is required');
  } else if (typeof raw.timestamp !== 'string' || !ISO_DATE.test(raw.timestamp)) {
    errors.push('timestamp must be a valid ISO 8601 date string');
  } else if (Number.isNaN(Date.parse(raw.timestamp))) {
    errors.push('timestamp is not a valid date');
  }

  // Type-specific rules only make sense once the type is known.
  const eventType = EVENT_TYPES.includes(raw.eventType) ? raw.eventType : null;
  let source = null;

  if (eventType) {
    const allowed = ALLOWED_SOURCES[eventType];
    const provided = raw.source;

    if (provided === undefined || provided === null || provided === '') {
      if (DEFAULT_SOURCE[eventType]) {
        source = DEFAULT_SOURCE[eventType];
      } else {
        errors.push('source is required');
      }
    } else if (!allowed.includes(provided)) {
      errors.push(
        `source must be ${allowed.map((s) => `"${s}"`).join(' or ')} for ${eventType} events`,
      );
    } else {
      source = provided;
    }

    const diagramIdField = DIAGRAM_ID_FIELD[eventType];
    if (!isNonEmptyString(raw[diagramIdField])) {
      errors.push(`${diagramIdField} is required for ${eventType} events`);
    }

    if (eventType === 'diagram_edit' && !isPlainObject(raw.diagram_json)) {
      errors.push('diagram_json is required for diagram_edit events and must be an object');
    }

    if (eventType === 'ai_explanation' && !isNonEmptyString(raw.explanation_text)) {
      errors.push('explanation_text is required for ai_explanation events');
    }

    if (eventType === 'system_event') {
      if (!isNonEmptyString(raw.event_type)) {
        errors.push('event_type is required for system_event events');
      } else if (!SYSTEM_EVENT_KINDS.includes(raw.event_type)) {
        errors.push(`event_type must be one of: ${SYSTEM_EVENT_KINDS.join(', ')}`);
      }
      if (raw.changes !== undefined && !isPlainObject(raw.changes)) {
        errors.push('changes must be an object when provided');
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, event: null };
  }

  return {
    valid: true,
    errors: [],
    event: {
      eventId: raw.eventId.trim(),
      eventType,
      diagramId: String(raw[DIAGRAM_ID_FIELD[eventType]]).trim(),
      timestamp: new Date(raw.timestamp),
      source,
      // The submission preserved verbatim — this is the historical record.
      payload: raw,
      schemaVersion: SCHEMA_VERSION,
    },
  };
}

export { ALLOWED_SOURCES, SYSTEM_EVENT_KINDS, DIAGRAM_ID_FIELD };
