import http from 'node:http';
import process from 'node:process';

import { createApp } from './app.js';
import { config } from './config/environment.js';
import { connectDatabase, disconnectDatabase, ensureIndexes, redactUri } from './config/database.js';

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
      console.error(`[${config.serviceName}] error while closing server`, err);
    }

    try {
      await disconnectDatabase();
      log('MongoDB connection closed');
    } catch (dbError) {
      console.error(`[${config.serviceName}] error while closing MongoDB`, dbError);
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
    console.error(`[${config.serviceName}] server error`, err);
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
    console.error('');
    console.error(`[${config.serviceName}] MONGODB CONNECTION FAILED`);
    console.error(`[${config.serviceName}]   uri:    ${redactUri(config.mongodbUri)}`);
    console.error(`[${config.serviceName}]   reason: ${err.message}`);
    console.error(
      `[${config.serviceName}]   fix:    start MongoDB (Windows: net start MongoDB) ` +
        'or set MONGODB_URI in backend/.env',
    );
    console.error(`[${config.serviceName}] not starting the HTTP server.`);
    console.error('');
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
  console.error(`[${config.serviceName}] unhandled promise rejection`, reason);
  shutdown('unhandledRejection');
});

process.on('uncaughtException', (err) => {
  console.error(`[${config.serviceName}] uncaught exception`, err);
  shutdown('uncaughtException');
});

export default server;
