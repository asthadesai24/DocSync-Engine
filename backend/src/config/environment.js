import process from 'node:process';
import dotenv from 'dotenv';

// Loaded here so every importer of this module sees a populated process.env,
// including test files that import the app without going through server.js.
dotenv.config();

const SERVICE_NAME = 'documentation-reconciliation-engine';
const VALID_ENVIRONMENTS = ['development', 'test', 'production'];
const DEFAULT_PORT = 5000;
const DEFAULT_CORS_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173';
const DEFAULT_MONGODB_URI = 'mongodb://localhost:27017/documentation_reconciliation';

function isBlank(raw) {
  return raw === undefined || raw === null || String(raw).trim() === '';
}

function readPort(raw) {
  if (isBlank(raw)) return DEFAULT_PORT;

  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid PORT "${raw}": expected an integer between 0 and 65535.`);
  }
  return port;
}

function readNodeEnv(raw) {
  if (isBlank(raw)) return 'development';

  const nodeEnv = String(raw).trim();
  if (!VALID_ENVIRONMENTS.includes(nodeEnv)) {
    throw new Error(
      `Invalid NODE_ENV "${raw}": expected one of ${VALID_ENVIRONMENTS.join(', ')}.`,
    );
  }
  return nodeEnv;
}

function readCorsOrigins(raw) {
  const value = isBlank(raw) ? DEFAULT_CORS_ORIGINS : String(raw);
  const origins = value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.length === 0) {
    throw new Error('Invalid CORS_ORIGINS: expected at least one origin.');
  }
  return Object.freeze(origins);
}

function readMongodbUri(raw) {
  const uri = isBlank(raw) ? DEFAULT_MONGODB_URI : String(raw).trim();

  if (!/^mongodb(\+srv)?:\/\/.+/.test(uri)) {
    throw new Error(
      'Invalid MONGODB_URI: expected a connection string starting with mongodb:// or mongodb+srv://.',
    );
  }
  return uri;
}

/**
 * Single validated configuration object. Throws at import time on bad input so
 * the process never starts in a half-configured state.
 */
export const config = Object.freeze({
  serviceName: SERVICE_NAME,
  port: readPort(process.env.PORT),
  nodeEnv: readNodeEnv(process.env.NODE_ENV),
  corsOrigins: readCorsOrigins(process.env.CORS_ORIGINS),
  mongodbUri: readMongodbUri(process.env.MONGODB_URI),
  mongoServerSelectionTimeoutMs: 5_000,
  shutdownTimeoutMs: 10_000,
});

export const isProduction = config.nodeEnv === 'production';
