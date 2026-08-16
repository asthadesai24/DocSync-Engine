import { Router } from 'express';

import { getDiagramEvents, postEvent } from '../controllers/eventController.js';

const router = Router();

// Append-only store: no PUT, PATCH, or DELETE routes exist by design.
router.post('/events', postEvent);
router.get('/events/:diagramId', getDiagramEvents);

export default router;
