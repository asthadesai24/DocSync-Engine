/**
 * The reconciled diagram, as JSON. `systemChanges` is shown separately because
 * it is what a system event applied on top of the drawn diagram, not part of it.
 */
function DiagramJsonView({ diagram }) {
  if (!diagram || diagram.content == null) {
    return (
      <section className="panel" aria-labelledby="diagram-heading">
        <h2 id="diagram-heading">Diagram JSON</h2>
        <p className="message">No diagram content has been recorded for this diagram.</p>
      </section>
    );
  }

  return (
    <section className="panel" aria-labelledby="diagram-heading">
      <h2 id="diagram-heading">Diagram JSON</h2>

      <pre className="json-block">{JSON.stringify(diagram.content, null, 2)}</pre>

      {diagram.systemChanges != null && (
        <>
          <h3 className="panel__subheading">Applied system changes</h3>
          <pre className="json-block">{JSON.stringify(diagram.systemChanges, null, 2)}</pre>
        </>
      )}
    </section>
  );
}

export default DiagramJsonView;
