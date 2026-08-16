import { requestJson } from './apiClient.js';

/**
 * GET /health — returns { status, service }.
 * Components must go through this module rather than calling fetch directly.
 */
export function fetchHealth(options = {}) {
  return requestJson('/health', options);
}
