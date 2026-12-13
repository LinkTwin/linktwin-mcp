/**
 * Error types thrown by the LinkTwin client.
 *
 * The LinkTwin API does not consistently use HTTP status codes for logical
 * failures: most error responses carry HTTP 200 with an `error` flag in the
 * JSON body (e.g. `{ "error": 1, "message": "..." }`). The client normalizes
 * all of these into a single {@link LinkTwinApiError} so callers only have to
 * try/catch one thing.
 */

/** Thrown when the client is constructed or used without a usable configuration. */
export class LinkTwinConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LinkTwinConfigError";
  }
}

export interface LinkTwinApiErrorOptions {
  /** HTTP status code of the response, when available. */
  status?: number;
  /** The raw `error` flag value returned by the API (e.g. 1, "1", 429). */
  apiError?: unknown;
  /** Machine-readable error code returned by the API, if any. */
  code?: string;
  /** The full parsed response body, for callers that need extra fields. */
  body?: unknown;
  /** Seconds to wait before retrying, parsed from a rate-limit response. */
  retryAfter?: number;
}

/**
 * Raised for any unsuccessful LinkTwin API call: transport failures, non-JSON
 * responses, auth failures (403), rate limiting (429) and logical errors
 * (`error != 0`).
 */
export class LinkTwinApiError extends Error {
  readonly status?: number;
  readonly apiError?: unknown;
  readonly code?: string;
  readonly body?: unknown;
  readonly retryAfter?: number;

  constructor(message: string, options: LinkTwinApiErrorOptions = {}) {
    super(message);
    this.name = "LinkTwinApiError";
    this.status = options.status;
    this.apiError = options.apiError;
    this.code = options.code;
    this.body = options.body;
    this.retryAfter = options.retryAfter;
  }

  /** True when the failure was caused by an invalid/missing/disabled API key. */
  get isAuthError(): boolean {
    return this.status === 401 || this.status === 403;
  }

  /** True when the failure was caused by hitting the API rate limit. */
  get isRateLimited(): boolean {
    return this.status === 429 || this.apiError === 429 || this.apiError === "429";
  }

  /** True when the failure was caused by a plan/account limit (links/clicks). */
  get isLimitReached(): boolean {
    const body = this.body as { limitReached?: boolean } | undefined;
    return body?.limitReached === true;
  }
}
