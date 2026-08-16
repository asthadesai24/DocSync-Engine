import * as healthService from '../services/health.service.js';

// Controllers stay thin: translate HTTP to a service call and back.

export function getHealth(req, res) {
  res.status(200).json(healthService.getHealthStatus());
}

export function getHealthDetails(req, res) {
  res.status(200).json(healthService.getHealthDetails());
}
