/**
 * Converts an unmatched route into a 404 error and forwards it, so that
 * errorHandler stays the only place that writes an error response body.
 */
export function notFound(req, res, next) {
  const error = new Error(`Route ${req.method} ${req.originalUrl} does not exist.`);
  error.status = 404;
  error.code = 'NOT_FOUND';
  error.expose = true;
  next(error);
}
