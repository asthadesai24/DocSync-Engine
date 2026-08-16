import {
  EventValidationError,
  getEventsForDiagram,
  ingestEvent,
} from '../services/eventService.js';
import { reconcileAfterIngest } from '../services/reconciliationService.js';

/**
 * POST /events — append one event to the immutable store, then reconcile.
 * 201 on insert, 200 when the eventId was already stored.
 *
 * Flow: save event -> reconciliation engine -> update state -> audit record.
 */
export async function postEvent(req, res, next) {
  try {
    const { duplicate, event } = await ingestEvent(req.body);

    if (duplicate) {
      // Nothing was appended, so nothing new was decided and no audit record is
      // written. The response shape stays exactly as it was before reconciliation
      // existed, because a duplicate is a no-op by definition.
      res.status(200).json({
        success: true,
        duplicate: true,
        message: 'Event already exists',
        eventId: event.eventId,
      });
      return;
    }

    res.status(201).json({
      success: true,
      duplicate: false,
      event,
      reconciliation: await reconcileFor(event),
    });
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
 * Reconciles after a successful append, without letting a reconciliation failure
 * turn into a failed request.
 *
 * The event is already in the append-only store and cannot be rolled back. A 500
 * here would tell the client the submission failed when it did not, and the
 * client would retry into a 200 duplicate. So the append is reported as the
 * success it was, and the reconciliation problem is surfaced alongside it.
 */
async function reconcileFor(event) {
  try {
    return await reconcileAfterIngest(event.diagramId, event.eventId);
  } catch (err) {
    console.error(
      `[reconciliation] failed for event ${event.eventId} on diagram ${event.diagramId}:`,
      err.message,
    );

    return {
      diagramId: event.diagramId,
      error: {
        code: err.code ?? 'RECONCILIATION_FAILED',
        message: 'The event was stored but could not be reconciled.',
      },
    };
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
