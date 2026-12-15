import "server-only"
import { getAdminDb } from "@/lib/firebase-admin"
import { AuthFailure, charge, cooldown, digest, evaluate, hour, newCode, nonce, ttl, type Budget, type Challenge, type Purpose } from "./code-policy"

const secret = () => process.env.AUTH_OTP_SECRET || process.env.FIREBASE_PRIVATE_KEY || ""
const docs = () => getAdminDb().collection("authEmailChallenges")
const budgets = () => getAdminDb().collection("authEmailBudgets")
const mailbox = (email: string) => digest(secret(), "email", email)

export async function reserve(email: string, purpose: Purpose, req: Request) {
  const code = newCode()
  const id = nonce()
  const key = mailbox(email)
  // Only trust the platform-overwritten client IP. Other hosts share a conservative bucket.
  const ip = (process.env.VERCEL === "1" && req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()) || "shared"
  const emailRef = budgets().doc(key)
  const ipRef = budgets().doc(digest(secret(), "source", ip))
  const ref = docs().doc(key)
  await getAdminDb().runTransaction(async tx => {
    const [address, source] = await tx.getAll(emailRef, ipRef)
    const now = Date.now()
    const a = charge(address.data() as Budget | undefined, now, 5, cooldown * 1000)
    const b = charge(source.data() as Budget | undefined, now, 40, 0)
    tx.set(emailRef, { ...a, deleteAfter: new Date(now + hour) })
    tx.set(ipRef, { ...b, deleteAfter: new Date(now + hour) })
    tx.set(ref, { purpose, id, attempts: 0, proof: digest(secret(), id, code), expires: now + ttl, deleteAfter: new Date(now + ttl) })
  })
  return { id, code }
}

export async function consume(email: string, id: string, code: unknown, purpose: Purpose) {
  const invalid = () => new AuthFailure("That code is invalid or has expired. Please try again.")
  if (!/^[a-f0-9]{64}$/.test(id) || typeof code !== "string" || !/^\d{6}$/.test(code)) throw invalid()
  const ref = docs().doc(mailbox(email))
  const ok = await getAdminDb().runTransaction(async tx => {
    const challenge = (await tx.get(ref)).data() as Challenge | undefined
    const result = evaluate(challenge, id, purpose, digest(secret(), id, code), Date.now())
    if (result === "consume") tx.delete(ref)
    if (result === "count") tx.update(ref, { attempts: challenge!.attempts + 1 })
    return result === "consume"
  })
  // Reject only after commit so failed attempts actually persist.
  if (!ok) throw invalid()
}
