import { useCallback, useEffect, useState } from 'react';

import { fetchHealth } from '../services/healthApi.js';

const INITIAL_STATE = { status: 'loading', data: null, error: null };

/**
 * Tracks backend reachability.
 *
 * status: 'loading' | 'connected' | 'degraded' | 'error'
 * Stale responses are ignored, so unmounting or a rapid retry cannot write
 * an outdated result into state.
 */
export function useBackendHealth() {
  const [state, setState] = useState(INITIAL_STATE);
  const [attempt, setAttempt] = useState(0);

  const refresh = useCallback(() => setAttempt((current) => current + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    setState((previous) => ({ ...previous, status: 'loading', error: null }));

    fetchHealth({ signal: controller.signal })
      .then((data) => {
        if (!active) return;
        setState({
          status: data?.status === 'ok' ? 'connected' : 'degraded',
          data,
          error: null,
        });
      })
      .catch((error) => {
        if (!active || error.name === 'AbortError') return;
        setState({ status: 'error', data: null, error });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt]);

  return { ...state, refresh };
}

export default useBackendHealth;
