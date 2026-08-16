import { useCallback, useEffect, useState } from 'react';

import { fetchDashboardData } from '../services/reconciliationApi.js';

const IDLE = { status: 'idle', data: null, error: null };

/**
 * Loads one diagram's reconciled state and audit trail.
 *
 * status: 'idle' | 'loading' | 'loaded' | 'error'
 *
 * A response that arrives after the caller has asked for a different diagram is
 * discarded, so a slow request cannot overwrite a newer one.
 */
export function useReconciliation(diagramId) {
  const [state, setState] = useState(IDLE);
  const [attempt, setAttempt] = useState(0);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);

  useEffect(() => {
    const wanted = diagramId?.trim();
    if (!wanted) {
      setState(IDLE);
      return undefined;
    }

    const controller = new AbortController();
    let active = true;

    setState((previous) => ({ ...previous, status: 'loading', error: null }));

    fetchDashboardData(wanted, { signal: controller.signal })
      .then((data) => {
        if (!active) return;
        setState({ status: 'loaded', data, error: null });
      })
      .catch((error) => {
        if (!active || error.name === 'AbortError') return;
        setState({ status: 'error', data: null, error });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [diagramId, attempt]);

  return { ...state, reload };
}

export default useReconciliation;
