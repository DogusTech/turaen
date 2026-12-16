/**
 * Shared outbound-fetch hardening for cloud calls.
 *
 * Node/undici collapses DNS, TLS, socket and connection-reset failures into a
 * bare `TypeError: fetch failed` with the real reason hidden on `error.cause`.
 * That makes Azure AI Foundry outages look like an opaque "fetch failed" string.
 *
 * This module adds, for any outbound request:
 *   1. Bounded exponential backoff on *transient* network faults only.
 *   2. A readable explanation that surfaces `cause.code`, `cause.message`,
 *      HTTP status and timeouts instead of the bare message.
 *
 * It never retries when the `AbortSignal` was aborted (user/caller cancelled),
 * and callers must treat HTTP 4xx as decisive rather than rebroadcasting them.
 *
 * The file is intentionally dependency-free so it can be imported from a
 * Next.js route handler, the Electron main process or a test harness.
 */

/** Node/libuv `error.code` values that indicate a short-lived network fault. */
const TRANSIENT_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENETDOWN",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_CONNECT_ERROR",
  "ERR_SOCKET_CONNECTION_TIMEOUT",
]);

/**
 * TLS/OpenSSL codes for a handshake that failed mid-flight.
 *
 * Only transient wants-read/write and connection-reset style alerts belong
 * here. Permanent trust failures (self-signed / expired / mismatched cert,
 * `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `EPROTO`) are fatal configuration errors:
 * retrying them just burns the caller's latency budget and must be surfaced
 * immediately instead.
 */
const TRANSIENT_TLS_ERROR_CODES = new Set([
  "ERR_SSL_WANT_READ",
  "ERR_SSL_WANT_WRITE",
  "ERR_SSL_TLSV1_ALERT",
]);

const TRANSIENT_MESSAGE_PATTERN =
  /fetch failed|socket hang up|other side closed|connection (?:reset|refused|closed|error)|terminated|premature close|econnreset|econnrefused|etimedout|eai_again|enotfound|network|tls|ssl|handshake|und_err|timeout/i;

/** Resolves once `ms` has elapsed, unless the signal aborts first. */
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("Aborted"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("Aborted"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Unwraps the `cause` chain so the true network reason is visible.
 * `fetch failed` wraps `Error: getaddrinfo ENOTFOUND host` (or similar).
 */
export function rootCause(error: unknown): Error | undefined {
  let current: unknown = error;
  let deepest: Error | undefined;
  for (let depth = 0; depth < 6 && current; depth += 1) {
    if (!(current instanceof Error)) break;
    deepest = current;
    if (!("cause" in current) || !(current as { cause?: unknown }).cause) break;
    current = (current as { cause?: unknown }).cause;
  }
  return deepest;
}

/** Reads a stable `code` from an error or any error in its `cause` chain. */
export function errorCode(error: unknown): string {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current; depth += 1) {
    if (typeof current === "object" && current !== null) {
      const code = (current as { code?: unknown }).code;
      if (typeof code === "string" && code) return code;
      const errno = (current as { errno?: unknown }).errno;
      if (typeof errno === "string" && errno) return errno;
    }
    if (current instanceof Error && current.cause) {
      current = current.cause;
      continue;
    }
    break;
  }
  return "";
}

/** True for `AbortError` raised by an `AbortController`/`AbortSignal.timeout`. */
export function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "AbortError" || error.name === "TimeoutError") return true;
  const cause = error.cause;
  return cause instanceof Error && cause.name === "AbortError";
}

/**
 * Classifies a thrown fetch error.
 *
 * `aborted` is checked first so caller-driven cancellation and timeouts are
 * never retried. `transient` means a safe-to-retry DNS/TLS/socket fault.
 */
export function classifyFetchError(error: unknown, signal?: AbortSignal): {
  aborted: boolean;
  transient: boolean;
  code: string;
  reason: string;
} {
  const aborted = Boolean(signal?.aborted) || isAbortError(error);
  const code = errorCode(error);
  const cause = rootCause(error);
  const reason = cause?.message || (error instanceof Error ? error.message : String(error)) || "unknown error";
  const text = `${code} ${reason}`.toLowerCase();

  const transient =
    !aborted &&
    (code ? TRANSIENT_ERROR_CODES.has(code) || TRANSIENT_TLS_ERROR_CODES.has(code) : TRANSIENT_MESSAGE_PATTERN.test(text));

  return { aborted, transient, code, reason };
}

/**
 * Human-readable, actionable detail for a failed outbound call.
 * Falls back to the HTTP status / timeout hint when no cause is available so
 * the UI never has to display a bare `fetch failed`.
 */
export function describeFetchFailure(options: {
  error?: unknown;
  signal?: AbortSignal;
  status?: number;
  timeoutMs?: number;
}): string {
  const { error, signal, status, timeoutMs } = options;
  const parts: string[] = [];

  if (typeof status === "number" && status > 0) parts.push(`HTTP ${status}`);

  const cause = error ? rootCause(error) : undefined;
  const code = error ? errorCode(error) : "";
  const causeMessage = cause?.message && cause.message !== "fetch failed" ? cause.message : "";

  if (code) parts.push(`code=${code}`);
  if (causeMessage) parts.push(`cause=${causeMessage}`);

  if (!code && !causeMessage) {
    if (typeof timeoutMs === "number" && timeoutMs > 0) parts.push(`timed out after ${timeoutMs}ms`);
    else if (!status) parts.push("no response (DNS/TLS/connection failure)");
  }
  if (signal?.aborted) parts.push("aborted before completion");

  if (!parts.length && error instanceof Error) parts.push(error.message);
  return parts.join(", ") || "unknown network failure";
}

export interface FetchWithRetryOptions extends RequestInit {
  /** Maximum retry attempts after the initial try. Defaults to 3. */
  retries?: number;
  /** Base delay in ms; grows exponentially (base, 2x, 4x...) with jitter. */
  baseDelayMs?: number;
  /** Upper bound for a single backoff sleep. Defaults to 4000ms. */
  maxDelayMs?: number;
  /** Called whenever a retry is about to be scheduled (for logging/telemetry). */
  onRetry?: (info: { attempt: number; delayMs: number; code: string; reason: string }) => void;
  /** Override used to detect an already-aborted signal; defaults to `init.signal`. */
  abortSignal?: AbortSignal;
}

/**
 * `fetch` with bounded retry for transient DNS/TLS/socket failures.
 *
 * Mutating requests can be replayed only on known pre-dispatch connection
 * failures. A response lost after dispatch is not evidence that a POST failed.
 *
 * HTTP responses are returned as-is: 4xx auth/validation errors are never
 * retried, and 5xx/429 are left to the caller's own policy.
 */
export async function fetchWithRetry(url: string, init: FetchWithRetryOptions = {}): Promise<Response> {
  const { retries = 3, baseDelayMs = 300, maxDelayMs = 4_000, onRetry, abortSignal, ...requestInit } = init;
  const signal = abortSignal ?? requestInit.signal ?? undefined;

  for (let attempt = 0; ; attempt += 1) {
    if (signal?.aborted) {
      const abortError = new Error("Request aborted before dispatch");
      abortError.name = "AbortError";
      throw abortError;
    }
    try {
      return await fetch(url, { ...requestInit, signal });
    } catch (error) {
      // An abort observed after a failure must short-circuit the loop: the
      // caller cancelled, so rethrowing the raw TypeError would mask that.
      if (signal?.aborted || isAbortError(error)) {
        const abortError = new Error("Request aborted");
        abortError.name = "AbortError";
        abortError.cause = error;
        throw abortError;
      }
      const { transient, code, reason } = classifyFetchError(error, signal);
      const readOnly = /^(GET|HEAD|OPTIONS)$/i.test(requestInit.method || "GET");
      const beforeDispatch = /^(EAI_AGAIN|ENOTFOUND|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|UND_ERR_CONNECT_TIMEOUT)$/.test(code);
      if (!transient || (!readOnly && !beforeDispatch) || attempt >= retries) throw error;

      const delayMs = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt) + Math.floor(Math.random() * 120);
      onRetry?.({ attempt: attempt + 1, delayMs, code, reason });
      await delay(delayMs, signal);
    }
  }
}