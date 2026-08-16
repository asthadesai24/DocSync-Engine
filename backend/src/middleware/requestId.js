import { randomUUID } from 'node:crypto';

/**
 * Attaches a correlation id to every request and echoes it back as a header so
 * a single call can be traced across client logs, API logs, and error bodies.
 */
export function requestId(req, res, next) {
  const incoming = req.get('x-request-id');
  req.id = incoming && incoming.trim() !== '' ? incoming.trim() : randomUUID();
  res.set('x-request-id', req.id);
  next();
}
