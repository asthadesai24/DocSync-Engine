import { getReconciliation } from '../services/reconciliationService.js';

/**
 * GET /reconciliation/:diagramId — the current reconciled state plus the audit
 * trail that produced it, ordered by event timestamp ASC.
 */
export async function getDiagramReconciliation(req, res, next) {
  try {
    const { diagramId } = req.params;
    const { currentState, history } = await getReconciliation(diagramId);

    res.status(200).json({
      success: true,
      diagramId,
      currentState,
      history,
    });
  } catch (err) {
    next(err);
  }
}
