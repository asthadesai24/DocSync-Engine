import http from 'node:http';
import process from 'node:process';

import { createApp } from './app.js';
import { config } from './config/environment.js';
import { connectDatabase, disconnectDatabase, ensureIndexes } from './config/database.js';
import { logFailure } from './config/logging.js';

const server = http.createServer(createApp());
let shuttingDown = false;

function log(message) {
  console.log(`[${config.serviceName}] ${message}`);
}

/**
 * Idempotent graceful shutdown: stop accepting connections, let in-flight
 * requests drain, and hard-exit if draining exceeds the configured timeout.
 */
function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`${reason} received — shutting down`);

  const forceExit = setTimeout(() => {
    console.error(`[${config.serviceName}] shutdown timed out — forcing exit`);
    process.exit(1);
  }, config.shutdownTimeoutMs);
  forceExit.unref();

  server.close(async (err) => {
    if (err) {
      logFailure('HTTP shutdown failed', err);
    }

    try {
      await disconnectDatabase();
      log('MongoDB connection closed');
    } catch (dbError) {
      logFailure('MongoDB shutdown failed', dbError);
    }

    clearTimeout(forceExit);
    log('shutdown complete');
    process.exit(err ? 1 : 0);
  });
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(
      `[${config.serviceName}] port ${config.port} is already in use. ` +
        'Stop the other process or set a different PORT in backend/.env.',
    );
  } else {
    logFailure('HTTP server failed', err);
  }
  process.exit(1);
});

/**
 * Dependencies connect before the port opens. A server that is listening but
 * cannot reach its event store would accept writes it can never store.
 */
async function start() {
  try {
    await connectDatabase();
    const models = await ensureIndexes();
    log(`indexes ready for model(s): ${models.join(', ')}`);
  } catch (err) {
    logFailure('MongoDB connection or index setup failed', err);
    process.exit(1);
  }

  server.listen(config.port, () => {
    log(`listening on http://localhost:${config.port} (env: ${config.nodeEnv})`);
    log(`health check:     GET  http://localhost:${config.port}/health`);
    log(`event ingestion:  POST http://localhost:${config.port}/events`);
    log(`event history:    GET  http://localhost:${config.port}/events/:diagramId`);
  });
}

await start();

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logFailure('Unhandled promise rejection', reason);
  shutdown('unhandledRejection');
});

process.on('uncaughtException', (err) => {
  logFailure('Uncaught exception', err);
  shutdown('uncaughtException');
});

export default server;
