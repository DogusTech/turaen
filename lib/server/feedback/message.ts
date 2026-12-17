import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import { sender } from "../../email/zoho.cjs"

export const DAY = 86_400_000
export const digest = (value: string) => createHash("sha256").update(value).digest("hex")
export const normalize = (value?: string) => (value ?? "").trim().toLowerCase()
export const validEmail = (email: string) => email.length <= 254 && z.string().email().safeParse(email).success
type User = { uid: string; email?: string; emailVerified: boolean; disabled: boolean }
export function eligible(user: User, includeUnverified: boolean) {
  const email = normalize(user.email)
  return !user.disabled && (user.emailVerified === true || includeUnverified) && email !== sender && validEmail(email)
}
export function settings(env: NodeJS.ProcessEnv = process.env) {
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const n = Number(env[name] ?? fallback)
    if (!Number.isSafeInteger(n) || n < min || n > max) throw Error("Invalid campaign limit")
    return n
  }
  return { enabled: env.FEEDBACK_CAMPAIGN_ENABLED === "true", includeUnverified: env.INCLUDE_UNVERIFIED === "true",
    cooldown: integer("FEEDBACK_COOLDOWN_DAYS", 14, 3, 365) * DAY,
    perRun: integer("FEEDBACK_MAX_PER_RUN", 5, 1, 10), daily: integer("FEEDBACK_MAX_DAILY", 25, 1, 25) }
}
function signature(payload: string, secret = process.env.FEEDBACK_UNSUBSCRIBE_SECRET) {
  if (!secret || Buffer.byteLength(secret) < 32) throw Error("Missing unsubscribe signing secret")
  return createHmac("sha256", secret).update(`feedback/v1/${payload}`).digest("base64url")
}
export function unsubscribeToken(emailId: string, uidId: string, secret?: string) {
  const payload = `${emailId}.${uidId}`
  return `${payload}.${signature(payload, secret)}`
}
export function verifyToken(token: string, secret?: string) {
  if (!/^[a-f0-9]{64}\.[a-f0-9]{64}\.[A-Za-z0-9_-]{43}$/.test(token)) return null
  const [emailId, uidId, mac] = token.split(".")
  return timingSafeEqual(Buffer.from(mac), Buffer.from(signature(`${emailId}.${uidId}`, secret))) ? { emailId, uidId } : null
}

const notes = [
  ["How did Turaen feel on your project?", "Did anything click the first time you tried Turaen? I’d also like to know where you got stuck, or what might stop you opening it for a real project."],
  ["Where did Turaen get in your way?", "If you could remove one snag from setup, the Windows app, Ollama, or your editing workflow, which would you pick? Just the step you were on is enough."],
  ["What would you keep in Turaen?", "Thinking back to your last session, was there something you’d miss if it disappeared? A small detail in the editor or the way a diff reads counts."],
  ["What would bring you back to Turaen?", "Is there a task you still switch tools to finish? I’d love to hear the one change that would make you open Turaen more often."],
] as const
export const templateCount = notes.length
export function message(email: string, index: number, token: string) {
  const [subject, question] = notes[index]
  const link = `https://turaen.com/api/email/unsubscribe?token=${token}`
  const intro = "Hi, it’s Doğuş, the developer behind Turaen."
  const reply = "Even a one-line reply helps."
  const footer = "You can also reply with 'unsubscribe' and I’ll remove you from these notes."
  const from = { name: "Doğuş Yılmaz", address: sender }
  return { from, replyTo: from, to: [email], subject,
    headers: { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    text: `${intro}\n\n${question}\n\n${reply}\n\nDoğuş Yılmaz\nFounder, Aeternexus, Inc.\nturaen.com\n\nUnsubscribe: ${link}\n${footer}`,
    html: `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><body style="margin:0;background:#fafafa;color:#171717;font:16px/1.55 Inter,'Segoe UI',Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" style="max-width:560px;background:#fff;border:1px solid #ddd"><tr><td style="padding:24px"><strong>Turaen</strong><p>${intro}</p><p>${question}</p><p>${reply}</p><p>Doğuş Yılmaz<br>Founder, Aeternexus, Inc.<br>turaen.com</p><p style="font-size:13px;color:#555"><a href="${link}">Unsubscribe</a>. ${footer}</p></td></tr></table></td></tr></table></body></html>` }
}
