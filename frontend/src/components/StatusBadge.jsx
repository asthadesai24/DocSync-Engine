const LABELS = {
  current: 'CURRENT',
  stale: 'STALE',
  none: 'MISSING',
};

const HINTS = {
  current: 'Generated from the diagram version currently in state.',
  stale: 'The diagram changed after this explanation was written.',
  none: 'No AI explanation has been recorded for this diagram.',
};

/**
 * The explanation's standing against the current diagram. The backend's 'none'
 * is shown as MISSING, which is what it means to a reader.
 */
function StatusBadge({ status }) {
  const known = Object.prototype.hasOwnProperty.call(LABELS, status);
  const label = known ? LABELS[status] : String(status ?? 'unknown').toUpperCase();
  const modifier = known ? status : 'unknown';

  return (
    <span className={`badge badge--${modifier}`} title={HINTS[status] ?? ''}>
      {label}
    </span>
  );
}

export default StatusBadge;
