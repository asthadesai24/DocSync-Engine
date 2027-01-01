// Callers supply a fixed operation label. Never serialize driver errors, URLs,
// request headers or payloads. Only known diagnostic codes may leave this module.
const safeCodes = new Set([
  'EADDRINUSE', 'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT',
  'EACCES', 'ENOENT', 13, 18, 11000,
]);

export function logFailure(operation, error, status) {
  const http = Number.isInteger(status) && status >= 400 && status <= 599;
  const level = http && status < 500 ? 'warn' : 'error';
  const code = error?.code;
  const diagnostic = safeCodes.has(code) ? ` code=${code}` : '';
  console[level](`[${level}] ${operation}${http ? ` status=${status}` : ''}${diagnostic}`);
}
