import "server-only";
import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Shared primitives for the Turaen 6-digit password-reset flow.
 *
 * The flow has three legs:
 *   1. `send-code`     → email a 6-digit numeric code.
 *   2. `verify-code`   → exchange that code for a short-lived reset token.
 *   3. `reset-password`→ spend the reset token to change the password.
 *
 * State is intentionally stateless: a single HMAC-signed challenge token (sent
 * to the browser as an HttpOnly cookie) carries the SHA-256 hash of the code,
 * its expiry and an attempt counter. That keeps the OTP verifiable on any
 * serverless instance without a Firestore round-trip, while the raw code never
 * leaves the email inbox.
 */

export const CODE_TTL_SECONDS = 10 * 60; // 10 minutes
export const MAX_ATTEMPTS = 5;
export const RESET_TOKEN_TTL_SECONDS = 5 * 60; // 5 minutes to spend the reset token

export const CHALLENGE_COOKIE = "ta_fp_challenge";
export const RESET_COOKIE = "ta_fp_reset";

function signingSecret(): string {
  return (
    process.env.JWT_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    process.env.RESEND_API_KEY ||
    "turaen-forgot-password-dev-secret"
  );
}

/** A cryptographically random 6-digit numeric code (100000–999999). */
export function generateSixDigitCode(): string {
  return randomInt(100000, 1000000).toString();
}

/** SHA-256 hash of the code, used so the plaintext code never persists. */
export function hashCode(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

/** Constant-time compare of two hex digests. */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function signChallenge<T extends object = ChallengePayload>(payload: T): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", signingSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyChallenge<T extends object = ChallengePayload>(token: string | undefined): T | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", signingSecret()).update(body).digest("base64url");
  if (!safeEqual(sig, expected)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

export type ChallengePayload = {
  /** Lower-cased account email the code was issued for. */
  email: string;
  /** SHA-256 hex digest of the 6-digit code. */
  codeHash: string;
  /** Unix epoch (seconds) after which the code is dead. */
  exp: number;
  /** Number of failed verification attempts so far. */
  attempts: number;
};

export type ResetPayload = {
  email: string;
  /** Unix epoch (seconds) after which the reset token is dead. */
  exp: number;
};

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
