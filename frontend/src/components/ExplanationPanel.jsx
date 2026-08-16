import StatusBadge from './StatusBadge.jsx';

/**
 * The AI explanation and whether it still describes the diagram. Divergence
 * between the two is the thing this project exists to detect, so the versions
 * behind the status are spelled out rather than left implied.
 */
function ExplanationPanel({ state }) {
  const status = state?.explanationStatus ?? 'none';
  const explanation = state?.explanation ?? null;

  return (
    <section className="panel" aria-labelledby="explanation-heading">
      <div className="panel__head">
        <h2 id="explanation-heading">AI Explanation</h2>
        <StatusBadge status={status} />
      </div>

      {explanation ? (
        <p className="explanation">{explanation}</p>
      ) : (
        <p className="message">No AI explanation has been recorded for this diagram.</p>
      )}

      {explanation && (
        <dl className="detail-grid">
          <dt>Explanation version</dt>
          <dd>v{state.explanationVersion}</dd>

          <dt>Generated from</dt>
          <dd>
            {state.generatedFromDiagramVersion == null
              ? '—'
              : `diagram v${state.generatedFromDiagramVersion}`}
          </dd>

          <dt>Current diagram</dt>
          <dd>v{state.diagramVersion}</dd>
        </dl>
      )}

      {status === 'stale' && (
        <p className="message message--warn">
          The diagram advanced to v{state.diagramVersion} after this explanation was
          generated from v{state.generatedFromDiagramVersion}, so it no longer describes
          the current diagram.
        </p>
      )}
    </section>
  );
}

export default ExplanationPanel;
