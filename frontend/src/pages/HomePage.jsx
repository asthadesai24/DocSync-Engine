import BackendStatusCard from '../components/BackendStatusCard.jsx';
import { useBackendHealth } from '../hooks/useBackendHealth.js';

function HomePage() {
  const { status, data, error, refresh } = useBackendHealth();

  return (
    <main className="page">
      <header className="page__header">
        <h1>AI-Powered Documentation Reconciliation Engine</h1>
        <p className="page__subtitle">Phase 1 Foundation</p>
      </header>

      <BackendStatusCard status={status} data={data} error={error} onRetry={refresh} />

      <section className="panel" aria-labelledby="scope-heading">
        <h2 id="scope-heading">Phase 1 Scope</h2>
        <ul className="checklist">
          <li>Express API with a validated environment configuration</li>
          <li>
            <code>GET /health</code> served through routes → controller → service
          </li>
          <li>CORS allowlist for the Vite dev server</li>
          <li>Central 404 and error middleware with a single JSON envelope</li>
          <li>React client calling the API through a dedicated service module</li>
        </ul>
        <p className="message">
          Persistence, event ingestion, reconciliation, and AI inference arrive in later
          phases.
        </p>
      </section>
    </main>
  );
}

export default HomePage;
