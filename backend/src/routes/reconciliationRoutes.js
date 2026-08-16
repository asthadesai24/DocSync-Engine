import { Router } from 'express';

import { getDiagramReconciliation } from '../controllers/reconciliationController.js';

const router = Router();

// Read-only: the reconciled state is derived from the event store, so there is
// nothing here to POST to. State changes go through POST /events.
router.get('/reconciliation/:diagramId', getDiagramReconciliation);

export default router;
