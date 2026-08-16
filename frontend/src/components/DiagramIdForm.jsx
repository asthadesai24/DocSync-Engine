import { useState } from 'react';

/**
 * Diagram id entry.
 *
 * Keeps its own draft text so typing does not fire a request per keystroke — the
 * parent only hears about it on submit. Submitting the id already loaded is
 * treated as a refresh rather than ignored.
 */
function DiagramIdForm({ value, busy, onSubmit, onReload }) {
  const [draft, setDraft] = useState(value);

  const handleSubmit = (event) => {
    event.preventDefault();

    const wanted = draft.trim();
    if (!wanted) return;

    if (wanted === value) onReload();
    else onSubmit(wanted);
  };

  return (
    <form className="panel" onSubmit={handleSubmit}>
      <label className="lookup__label" htmlFor="diagram-id">
        Diagram ID
      </label>

      <div className="lookup__row">
        <input
          id="diagram-id"
          className="lookup__input"
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="diagram-001"
          autoComplete="off"
          spellCheck="false"
        />
        <button type="submit" className="button" disabled={busy || draft.trim() === ''}>
          {busy ? 'Loading…' : 'Load'}
        </button>
      </div>

      <p className="message">
        Reads <code>GET /reconciliation/:diagramId</code>, and{' '}
        <code>GET /events/:diagramId</code> for each decision&apos;s event type and source.
      </p>
    </form>
  );
}

export default DiagramIdForm;
