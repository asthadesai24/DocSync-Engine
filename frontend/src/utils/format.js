/**
 * Backend timestamps are UTC ISO strings. They are rendered as UTC rather than
 * converted to local time so what the dashboard shows matches what the API
 * returned and the order the audit trail was sorted by.
 */
export function formatTimestamp(value) {
  if (!value) return '—';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);

  return `${date.toISOString().slice(0, 19).replace('T', ' ')}Z`;
}

/**
 * Turns a backend constant such as higher_authority_applied into readable text.
 * Callers keep the raw value available (as a title, or beside it) because that
 * is what actually appears in the API response.
 */
export function humanize(value) {
  if (!value) return '—';

  return String(value).replace(/_/g, ' ');
}
