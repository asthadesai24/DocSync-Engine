import { Router } from 'express';
import { getHealth, getHealthDetails } from '../controllers/health.controller.js';

const router = Router();

// Unversioned root path: the conventional location for infrastructure probes.
router.get('/health', getHealth);

// Versioned path carrying richer operational detail.
router.get('/api/v1/health', getHealthDetails);

export default router;
