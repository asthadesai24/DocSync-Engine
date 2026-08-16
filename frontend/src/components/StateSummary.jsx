import StatusBadge from './StatusBadge.jsx';
import { formatTimestamp } from '../utils/format.js';

/**
 * Headline figures for the reconciled state. Presentational — the caller owns
 * the request.
 */
function StateSummary({ diagramId, state, eventCount }) {
  const diagram = state?.diagram ?? null;

  return (
    <section className="panel" aria-labelledby="state-heading">
      <h2 id="state-heading">Current Reconciled State</h2>

      <div className="metrics">
        <div className="metric">
          <span className="metric__label">Diagram version</span>
          <span className="metric__value">v{state?.diagramVersion ?? 0}</span>
        </div>
        <div className="metric">
          <span className="metric__label">Explanation version</span>
          <span className="metric__value">v{state?.explanationVersion ?? 0}</span>
        </div>
        <div className="metric">
          <span className="metric__label">Explanation status</span>
          <span className="metric__value">
            <StatusBadge status={state?.explanationStatus} />
          </span>
        </div>
        <div className="metric">
          <span className="metric__label">Events stored</span>
          <span className="metric__value">{eventCount ?? '—'}</span>
        </div>
      </div>

      <dl className="detail-grid">
        <dt>Diagram ID</dt>
        <dd>
          <code>{diagramId}</code>
        </dd>

        <dt>Holding authority</dt>
        <dd>{diagram?.authority ? <code>{diagram.authority}</code> : '—'}</dd>

        <dt>Applied by</dt>
        <dd>{diagram?.updatedBy ? <code>{diagram.updatedBy}</code> : '—'}</dd>

        <dt>Changed at</dt>
        <dd>{formatTimestamp(diagram?.updatedAt)}</dd>

        <dt>Last processed event</dt>
        <dd>
          {state?.lastProcessedEvent ? (
            <code>{state.lastProcessedEvent.eventId}</code>
          ) : (
            '—'
          )}
        </dd>
      </dl>
    </section>
  );
}

export default StateSummary;
