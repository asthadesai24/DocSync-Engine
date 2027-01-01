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

function readPort(raw, production) {
  if (isBlank(raw)) return DEFAULT_PORT;

  const port = Number(raw);
  const min = production ? 1 : 0;
  if (!/^\d+$/.test(String(raw).trim()) || !Number.isInteger(port) || port < min || port > 65535) {
    throw new Error(`Invalid PORT: expected an integer between ${min} and 65535.`);
  }
  return port;
}

function readNodeEnv(raw) {
  if (isBlank(raw)) return 'development';

  const nodeEnv = String(raw).trim();
  if (!VALID_ENVIRONMENTS.includes(nodeEnv)) {
    throw new Error(
      `Invalid NODE_ENV: expected one of ${VALID_ENVIRONMENTS.join(', ')}.`,
    );
  }
  return nodeEnv;
}

function readCorsOrigins(raw) {
  const value = isBlank(raw) ? DEFAULT_CORS_ORIGINS : String(raw);
  const origins = value
    .split(',')
    .map((entry) => {
      const origin = entry.trim();
      // Reject paths and userinfo before URL normalization can discard them.
      if (/^https?:\/\/[^\s\\/?#@*]+\/?$/i.test(origin) && URL.canParse(origin)) {
        const url = new URL(origin);
        if (!url.hostname.includes('*')) return url.origin;
      }
      throw new Error('Invalid CORS_ORIGINS: expected comma-separated HTTP or HTTPS origins.');
    });
  return Object.freeze(origins);
}

function readMongodbUri(raw, passwordFile, production) {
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

  if (production && isBlank(raw)) {
    throw new Error('Production requires MONGODB_URI or MONGODB_PASSWORD_FILE.');
  }
  const uri = isBlank(raw) ? DEFAULT_MONGODB_URI : String(raw).trim();

  // Leave replica-set, SRV and driver option parsing to the MongoDB driver.
  const authority = /^mongodb(\+srv)?:\/\/([^/?#\s]+)(?:[/?][^\s#]*)?$/.exec(uri)?.[2];
  const hosts = authority?.split('@').pop();
  if (!hosts || authority.startsWith('@') || authority.split('@').length > 2 ||
      hosts.split(',').some((host) => !host || host.startsWith(':'))) {
    throw new Error('Invalid MONGODB_URI: expected a MongoDB connection string with a host.');
  }
  return uri;
}

/**
 * Single validated configuration object. Throws at import time on bad input so
 * the process never starts in a half-configured state.
 */
export function readConfig(env) {
  const nodeEnv = readNodeEnv(env.NODE_ENV);
  const production = nodeEnv === 'production';
  return Object.freeze({
    serviceName: SERVICE_NAME,
    port: readPort(env.PORT, production),
    nodeEnv,
    corsOrigins: readCorsOrigins(env.CORS_ORIGINS),
    mongodbUri: readMongodbUri(env.MONGODB_URI, env.MONGODB_PASSWORD_FILE, production),
    mongoServerSelectionTimeoutMs: 5_000,
    shutdownTimeoutMs: 10_000,
  });
}

export const config = readConfig(process.env);
export const isProduction = config.nodeEnv === 'production';
