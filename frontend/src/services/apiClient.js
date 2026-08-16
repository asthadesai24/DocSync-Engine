const DEFAULT_TIMEOUT_MS = 8000;

// Configured at build time by Vite. Trailing slashes are stripped so callers
// can always pass paths beginning with "/".
const baseUrl = (import.meta.env.VITE_API_URL ?? 'http://localhost:5000').replace(/\/+$/, '');

export { baseUrl as apiBaseUrl };

/**
 * Normalized transport error. Carries the backend's error envelope fields when
 * the server responded, and a synthetic code when it did not.
 */
export class ApiError extends Error {
  constructor(message, { status = 0, code = 'NETWORK_ERROR', requestId = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

/**
 * Single JSON transport for the app. Adds a request timeout, honours a
 * caller-supplied AbortSignal, and turns error envelopes into ApiError.
 */
export async function requestJson(path, options = {}) {
  const { signal, timeoutMs = DEFAULT_TIMEOUT_MS, headers, ...init } = options;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', forwardAbort, { once: true });
  }

  let response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { Accept: 'application/json', ...headers },
    });
  } catch (cause) {
    if (timedOut) {
      throw new ApiError(`Request to ${path} timed out after ${timeoutMs} ms.`, {
        code: 'TIMEOUT',
      });
    }
    // Caller cancelled (component unmounted): let the AbortError through so
    // the caller can ignore it rather than render a failure.
    if (signal?.aborted) throw cause;

    throw new ApiError(
      `Could not reach the API at ${baseUrl}. Is the backend running?`,
      { code: 'NETWORK_ERROR' },
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    const envelope = body?.error ?? {};
    throw new ApiError(
      envelope.message ?? `Request failed with status ${response.status}.`,
      {
        status: response.status,
        code: envelope.code ?? 'HTTP_ERROR',
        requestId: envelope.requestId ?? null,
      },
    );
  }

  return body;
}
