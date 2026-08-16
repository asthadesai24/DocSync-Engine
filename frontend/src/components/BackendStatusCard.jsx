import { apiBaseUrl } from '../services/apiClient.js';

const STATUS_LABELS = {
  loading: 'Checking…',
  connected: 'Connected',
  degraded: 'Degraded',
  error: 'Disconnected',
};

/**
 * Presentational status panel. All request state is owned by the caller.
 */
function BackendStatusCard({ status, data, error, onRetry }) {
  const label = STATUS_LABELS[status] ?? 'Unknown';
  const isFailure = status === 'error';

  return (
    <section className="panel" aria-labelledby="backend-status-heading">
      <h2 id="backend-status-heading">Backend Connection</h2>

      <p
        className="status-line"
        role={isFailure ? 'alert' : 'status'}
        aria-live="polite"
      >
        <span>Backend Status:</span>{' '}
        <strong className={`status status--${status}`}>{label}</strong>
      </p>

      <dl className="detail-grid">
        <dt>API base URL</dt>
        <dd>
          <code>{apiBaseUrl}</code>
        </dd>

        <dt>Endpoint</dt>
        <dd>
          <code>GET /health</code>
        </dd>

        <dt>Reported service</dt>
        <dd>{data?.service ? <code>{data.service}</code> : '—'}</dd>
      </dl>

      {isFailure && (
        <p className="message message--error">
          {error?.message ?? 'The backend could not be reached.'}
          {error?.code ? ` (${error.code})` : ''}
        </p>
      )}

      <button type="button" className="button" onClick={onRetry} disabled={status === 'loading'}>
        {status === 'loading' ? 'Checking…' : 'Re-check backend'}
      </button>
    </section>
  );
}

export default BackendStatusCard;
