import { Resend } from "resend";

/**
 * Shared Resend transport for every Turaen transactional email.
 *
 * One sender identity, one client factory, one source of truth:
 *
 *   - `RESEND_FROM_EMAIL` (e.g. `"Turaen <noreply@turaen.com>"`) wins when set,
 *     so a staging environment can send from a sandbox address without code
 *     changes. The production default is the verified `noreply@turaen.com`
 *     identity.
 *   - `isResendConfigured()` lets each caller keep its graceful fallback (log
 *     the code locally / point at `support@turaen.com`) instead of throwing a
 *     raw Resend error at the user.
 *
 * `resend` is created lazily on first use so importing this module never
 * requires a key at build time.
 */

const MOCK_KEY_MARKER = "re_mock_key";

/** The canonical sender: env override first, then the branded Turaen default. */
export const DEFAULT_FROM_EMAIL =
  process.env.RESEND_FROM_EMAIL || "Turaen <noreply@turaen.com>";

/** Resolves the sender address for a send, allowing a per-call override. */
export function resolveFromEmail(override?: string): string {
  return override || DEFAULT_FROM_EMAIL;
}

/**
 * True when a real (non-placeholder) Resend key is present. Callers should
 * gate their send on this and otherwise take their non-email fallback path.
 */
export function isResendConfigured(): boolean {
  const key = process.env.RESEND_API_KEY;
  return Boolean(key) && !key!.includes(MOCK_KEY_MARKER);
}

/**
 * Returns a Resend client for the current environment, or `null` when Resend is
 * not configured (missing / placeholder key). Never throws.
 */
export function getResendClient(): Resend | null {
  if (!isResendConfigured()) return null;
  const key = process.env.RESEND_API_KEY as string;
  return new Resend(key);
}
