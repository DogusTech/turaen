import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto"

export type Purpose = "signin" | "signup" | "password-signup" | "verify-password" | "recovery"
export const cooldown = 60
export const hour = 3600_000
export const ttl = 600_000
export class AuthFailure extends Error {
  constructor(message: string, readonly status = 400, readonly retry = 0) { super(message) }
}
export function emailAddress(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : ""
  if (email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email))
    throw new AuthFailure("Enter a valid email address.")
  return email
}
export function digest(secret: string, ...values: string[]) {
  if (secret.length < 32) throw new Error("Email verification is not configured")
  return createHmac("sha256", secret).update(JSON.stringify(values)).digest("hex")
}
export const nonce = () => randomBytes(32).toString("hex")
export const newCode = () => randomInt(1_000_000).toString().padStart(6, "0")

export type Challenge = { id: string; proof: string; purpose: Purpose; expires: number; attempts: number; lease?: { owner: string; until: number } | null }
export function evaluate(challenge: Challenge | undefined, id: string, purpose: Purpose, proof: string, now: number) {
  if (!challenge || id !== challenge.id || purpose !== challenge.purpose ||
      now >= challenge.expires || challenge.attempts >= 5) return "inactive"
  return timingSafeEqual(Buffer.from(challenge.proof, "hex"), Buffer.from(proof, "hex")) ? "consume" : "count"
}
export type Budget = { start: number; count: number; last: number }
export function charge(previous: Budget | undefined, now: number, limit: number, delay: number): Budget {
  if (previous && now < previous.last + delay)
    throw new AuthFailure("Please wait before requesting another code.", 429, Math.ceil((previous.last + delay - now) / 1000))
  const current = previous && now < previous.start + hour ? previous : { start: now, count: 0 }
  if (current.count >= limit)
    throw new AuthFailure("Too many requests. Please try again later.", 429, Math.ceil((current.start + hour - now) / 1000))
  return { start: current.start, count: current.count + 1, last: now }
}
