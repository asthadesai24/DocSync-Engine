import mongoose from 'mongoose';

import { config } from './environment.js';

// Fail fast rather than buffering queries forever when Mongo is unreachable.
mongoose.set('strictQuery', true);
mongoose.set('bufferCommands', false);

/**
 * Opens the single shared connection. Callers should await this before the HTTP
 * server starts listening.
 */
export async function connectDatabase() {
  await mongoose.connect(config.mongodbUri, {
    serverSelectionTimeoutMS: config.mongoServerSelectionTimeoutMs,
  });

  console.log(`[${config.serviceName}] MongoDB connected`);

  return mongoose.connection;
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}

/**
 * Builds every registered model's indexes and waits for them to exist.
 *
 * Mongoose kicks off index creation in the background, so without awaiting this
 * the first writes can land before the unique index is live — which would let
 * duplicate eventIds through. Uses createIndexes (additive), not syncIndexes,
 * so pre-existing indexes are never dropped.
 */
export async function ensureIndexes() {
  const built = [];

  for (const model of Object.values(mongoose.connection.models)) {
    await model.createIndexes();
    built.push(model.modelName);
  }

  return built;
}

export function isDatabaseConnected() {
  return mongoose.connection.readyState === 1;
}

/**
 * Connection facts for the health endpoint. Never includes credentials.
 */
export function getDatabaseStatus() {
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  return {
    connected: isDatabaseConnected(),
    state: states[mongoose.connection.readyState] ?? 'unknown',
    name: mongoose.connection.name ?? null,
  };
}
