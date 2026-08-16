import express from 'express';
import cors from 'cors';

import { config } from './config/environment.js';
import { requestId } from './middleware/requestId.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import healthRoutes from './routes/health.routes.js';
import eventRoutes from './routes/eventRoutes.js';
import reconciliationRoutes from './routes/reconciliationRoutes.js';

/**
 * Allowlist check. Requests without an Origin header (curl, probes,
 * server-to-server) are permitted; unknown browser origins are rejected
 * through the standard error envelope instead of silently failing.
 */
function corsOriginCheck(origin, callback) {
  if (!origin || config.corsOrigins.includes(origin)) {
    callback(null, true);
    return;
  }

  const error = new Error(`Origin "${origin}" is not allowed by the CORS policy.`);
  error.status = 403;
  error.code = 'CORS_ORIGIN_NOT_ALLOWED';
  error.expose = true;
  callback(error);
}

/**
 * Builds the Express application without binding a port, so tests and
 * server.js can both use it. Middleware order is significant.
 */
export function createApp() {
  const app = express();

  app.disable('x-powered-by');

  app.use(requestId);
  app.use(cors({ origin: corsOriginCheck, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use(healthRoutes);

  // Documented paths, plus the same routes under the versioned prefix.
  app.use(eventRoutes);
  app.use('/api/v1', eventRoutes);
  app.use(reconciliationRoutes);
  app.use('/api/v1', reconciliationRoutes);

  // 404 first, then the single error middleware — both must come after routes.
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export default createApp;
