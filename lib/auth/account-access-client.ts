export type EmailMethod = "signin" | "signup" | "password-signup" | "verify-password"
export type EmailChallenge = {
  id: string
  email: string
  purpose: EmailMethod
  expiresAt: number
  resendAt: number
}

export function otpDigits(value: string) {
  return value.replace(/[^0-9]/g, "").slice(0, 6)
}

export function restoreChallenge(raw: string | null, signup: boolean, now = Date.now()): EmailChallenge | null {
  try {
    const c = JSON.parse(raw || "null")
    const methods = signup ? ["signup", "password-signup"] : ["signin", "verify-password"]
    if (!c || !methods.includes(c.purpose) || typeof c.id !== "string" || !c.id ||
        typeof c.email !== "string" || !Number.isFinite(c.expiresAt) || c.expiresAt <= now ||
        !Number.isFinite(c.resendAt)) return null
    return { id: c.id, email: c.email, purpose: c.purpose, expiresAt: c.expiresAt, resendAt: c.resendAt }
  } catch {
    return null
  }
}

export class AccountRequestError extends Error {
  constructor(message: string, readonly retryAfter = 0) { super(message) }
}

type AuthReply = { id?: string; token?: string; created?: boolean; verified?: boolean; cooldown?: number; error?: string }

export async function postAccountCode(action: "send-code" | "verify-code", body: object): Promise<AuthReply> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30_000)
  try {
    const response = await fetch(`/api/auth/${action}`, {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: controller.signal,
    })
    const data = await response.json().catch(() => null)
    if (!response.ok || !data || typeof data !== "object") {
      throw new AccountRequestError(typeof data?.error === "string" ? data.error :
        "The verification service is unavailable. Please try again.", Number(response.headers.get("Retry-After")) || 0)
    }
    return data
  } catch (error) {
    if (error instanceof AccountRequestError) throw error
    throw new AccountRequestError("We couldn’t reach the verification service. Check your connection and try again.")
  } finally {
    clearTimeout(timer)
  }
}
