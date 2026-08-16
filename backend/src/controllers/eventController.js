import {
  EventValidationError,
  getEventsForDiagram,
  ingestEvent,
} from '../services/eventService.js';

/**
 * POST /events — append one event to the immutable store.
 * 201 on insert, 200 when the eventId was already stored.
 */
export async function postEvent(req, res, next) {
  try {
    const { duplicate, event } = await ingestEvent(req.body);

    if (duplicate) {
      res.status(200).json({
        success: true,
        duplicate: true,
        message: 'Event already exists',
        eventId: event.eventId,
      });
      return;
    }

    res.status(201).json({ success: true, duplicate: false, event });
  } catch (err) {
    if (err instanceof EventValidationError) {
      res.status(400).json({
        success: false,
        error: { message: 'Invalid event', details: err.details },
      });
      return;
    }
    next(err);
  }
}

/**
 * GET /events/:diagramId — that diagram's history in replay order.
 */
export async function getDiagramEvents(req, res, next) {
  try {
    const { diagramId } = req.params;
    const events = await getEventsForDiagram(diagramId);

    res.status(200).json({
      success: true,
      diagramId,
      count: events.length,
      events,
    });
  } catch (err) {
    next(err);
  }
}
