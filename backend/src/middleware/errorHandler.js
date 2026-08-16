import { isProduction } from '../config/environment.js';

const GENERIC_MESSAGE = 'An unexpected error occurred.';

function resolveStatus(err) {
  const candidate = err.status ?? err.statusCode;
  if (Number.isInteger(candidate) && candidate >= 400 && candidate <= 599) {
    return candidate;
  }
  // Malformed or oversized JSON bodies surface as body-parser errors.
  if (err.type === 'entity.parse.failed') return 400;
  if (err.type === 'entity.too.large') return 413;
  return 500;
}

function resolveCode(err, status) {
  if (typeof err.code === 'string' && err.code !== '') return err.code;
  if (err.type === 'entity.parse.failed') return 'INVALID_JSON';
  if (err.type === 'entity.too.large') return 'PAYLOAD_TOO_LARGE';
  return status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR';
}

/**
 * The single four-argument error middleware. Must be registered last.
 * Client errors expose their message; server errors never leak internals.
 */
export function errorHandler(err, req, res, next) {
  const status = resolveStatus(err);
  const code = resolveCode(err, status);
  const safeToExpose = status < 500 || err.expose === true;

  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl} requestId=${req.id}`, err);
  } else {
    console.warn(
      `[warn] ${req.method} ${req.originalUrl} requestId=${req.id} status=${status} code=${code}`,
    );
  }

  // Nothing useful can be sent once the response has started streaming.
  if (res.headersSent) {
    next(err);
    return;
  }

  const body = {
    error: {
      code,
      message: safeToExpose ? err.message : GENERIC_MESSAGE,
      requestId: req.id,
    },
  };

  if (err.details !== undefined) {
    body.error.details = err.details;
  }
  if (!isProduction && status >= 500 && err.stack) {
    body.error.stack = err.stack.split('\n');
  }

  res.status(status).json(body);
}
