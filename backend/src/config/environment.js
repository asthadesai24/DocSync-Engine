import { readFileSync } from 'node:fs';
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

function readMongodbUri(raw, passwordFile) {
  if (passwordFile !== undefined) {
    if (!isBlank(raw)) {
      throw new Error('Configure only one of MONGODB_URI and MONGODB_PASSWORD_FILE.');
    }
    let password;
    try {
      password = readFileSync(passwordFile, 'utf8').replace(/\r?\n$/, '');
    } catch {
      throw new Error('Cannot read MONGODB_PASSWORD_FILE.');
    }
    // Step 5 provisions 32 random bytes as unpadded base64url.
    if (!/^[A-Za-z0-9_-]{43}$/.test(password)) {
      throw new Error('Invalid MongoDB application password format.');
    }
    const database = 'documentation_reconciliation';
    return `mongodb://docsync_app:${encodeURIComponent(password)}@mongo:27017/${database}` +
      `?authSource=${database}&authMechanism=SCRAM-SHA-256`;
  }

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
  mongodbUri: readMongodbUri(process.env.MONGODB_URI, process.env.MONGODB_PASSWORD_FILE),
  mongoServerSelectionTimeoutMs: 5_000,
  shutdownTimeoutMs: 10_000,
});

export const isProduction = config.nodeEnv === 'production';
