import process from 'node:process';
import { config } from '../config/environment.js';
import { getDatabaseStatus } from '../config/database.js';

/**
 * The exact public health contract. Keep this payload stable — deployment
 * probes and the frontend both assert on it.
 */
export function getHealthStatus() {
  return {
    status: 'ok',
    service: config.serviceName,
  };
}

/**
 * Operational detail for humans and dashboards, served under /api/v1.
 */
export function getHealthDetails() {
  return {
    ...getHealthStatus(),
    environment: config.nodeEnv,
    uptimeSeconds: Number(process.uptime().toFixed(3)),
    timestamp: new Date().toISOString(),
    database: getDatabaseStatus(),
  };
}
