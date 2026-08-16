import { formatTimestamp, humanize } from '../utils/format.js';

const DECISION_HINTS = {
  applied: 'The event changed the state.',
  rejected: 'A real diagram change that lost to another change.',
  ignored: 'The event never competed — a duplicate, or a type with no effect.',
};

function versionLabel(record) {
  const from = record.previousVersion?.diagramVersion;
  const to = record.resultingVersion?.diagramVersion;

  if (to == null) return '—';
  if (from == null || from === to) return `v${to}`;

  return `v${from} → v${to}`;
}

/**
 * The audit trail, one row per recorded decision, in the order the API returned
 * it (event timestamp ascending).
 *
 * An eventId can appear more than once: a late-arriving event can change how an
 * earlier one was resolved, and the trail appends a revision rather than
 * rewriting it. Those rows carry a revision marker so a repeat does not read as
 * a bug.
 */
function HistoryTable({ history }) {
  if (history.length === 0) {
    return (
      <section className="panel" aria-labelledby="history-heading">
        <h2 id="history-heading">Reconciliation History</h2>
        <p className="message">No decisions have been recorded for this diagram yet.</p>
      </section>
    );
  }

  return (
    <section className="panel" aria-labelledby="history-heading">
      <div className="panel__head">
        <h2 id="history-heading">Reconciliation History</h2>
        <span className="count">
          {history.length} decision{history.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="table-scroll">
        <table className="history-table">
          <thead>
            <tr>
              <th scope="col">Timestamp</th>
              <th scope="col">Event</th>
              <th scope="col">Source</th>
              <th scope="col">Decision</th>
              <th scope="col">Reason</th>
              <th scope="col">Version</th>
            </tr>
          </thead>
          <tbody>
            {history.map((record) => (
              <tr key={record.auditId}>
                <td className="nowrap">{formatTimestamp(record.timestamp)}</td>

                <td>
                  <span className="event-type">{humanize(record.eventType)}</span>
                  <span className="event-id">
                    <code>{record.eventId}</code>
                  </span>
                  {record.revision > 1 && (
                    <span
                      className="chip"
                      title="A later event changed how this one was resolved, so the trail appended a new revision."
                    >
                      rev {record.revision}
                    </span>
                  )}
                </td>

                <td>{record.source ?? '—'}</td>

                <td>
                  <span
                    className={`decision decision--${record.decision}`}
                    title={DECISION_HINTS[record.decision] ?? ''}
                  >
                    {record.decision}
                  </span>
                </td>

                <td>
                  <span title={record.reason}>{humanize(record.reason)}</span>
                  {record.conflicts?.length > 0 && (
                    <span className="conflict-note">
                      {record.conflicts.map((conflict) => humanize(conflict.type)).join(', ')}
                    </span>
                  )}
                </td>

                <td className="nowrap">{versionLabel(record)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="message">Ordered by event timestamp, ascending.</p>
    </section>
  );
}

export default HistoryTable;
