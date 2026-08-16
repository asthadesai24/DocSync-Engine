import { useState } from 'react';

import BackendStatusCard from '../components/BackendStatusCard.jsx';
import DiagramIdForm from '../components/DiagramIdForm.jsx';
import DiagramJsonView from '../components/DiagramJsonView.jsx';
import ExplanationPanel from '../components/ExplanationPanel.jsx';
import HistoryTable from '../components/HistoryTable.jsx';
import StateSummary from '../components/StateSummary.jsx';
import { useBackendHealth } from '../hooks/useBackendHealth.js';
import { useReconciliation } from '../hooks/useReconciliation.js';

const DEFAULT_DIAGRAM_ID = 'diagram-001';

function DashboardPage() {
  const [diagramId, setDiagramId] = useState(DEFAULT_DIAGRAM_ID);
  const health = useBackendHealth();
  const { status, data, error, reload } = useReconciliation(diagramId);

  const isLoading = status === 'loading';
  const state = data?.currentState ?? null;

  // The backend answers for an unknown diagram with the empty initial state
  // rather than a 404, so "nothing here" is a state to render, not an error.
  const isEmpty =
    Boolean(data) && data.history.length === 0 && (state?.diagramVersion ?? 0) === 0;

  return (
    <main className="page page--wide">
      <header className="page__header">
        <h1>Documentation Reconciliation Dashboard</h1>
        <p className="page__subtitle">Reconciled state &amp; audit trail</p>
      </header>

      <BackendStatusCard
        status={health.status}
        data={health.data}
        error={health.error}
        onRetry={health.refresh}
      />

      <DiagramIdForm
        value={diagramId}
        busy={isLoading}
        onSubmit={setDiagramId}
        onReload={reload}
      />

      {isLoading && (
        <p className="message" role="status" aria-live="polite">
          Loading reconciliation for <code>{diagramId}</code>…
        </p>
      )}

      {status === 'error' && (
        <section className="panel panel--error" role="alert">
          <h2>Could not load reconciliation</h2>
          <p className="message message--error">
            {error?.message ?? 'The request failed.'}
            {error?.code ? ` (${error.code})` : ''}
          </p>
          <button type="button" className="button" onClick={reload}>
            Try again
          </button>
        </section>
      )}

      {/* Rendered whenever data is held, so a refresh does not blank the page. */}
      {data && isEmpty && (
        <section className="panel">
          <h2>No events for this diagram</h2>
          <p className="message">
            <code>{data.diagramId}</code> has no stored events, so there is nothing to
            reconcile. Submit events to <code>POST /events</code> and load it again.
          </p>
        </section>
      )}

      {data && !isEmpty && (
        <>
          <StateSummary
            diagramId={data.diagramId}
            state={state}
            eventCount={data.eventCount}
          />
          <DiagramJsonView diagram={state?.diagram} />
          <ExplanationPanel state={state} />
          <HistoryTable history={data.history} />
        </>
      )}
    </main>
  );
}

export default DashboardPage;
