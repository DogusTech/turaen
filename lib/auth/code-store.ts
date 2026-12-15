import "server-only"
import { getAdminDb } from "@/lib/firebase-admin"
import { AuthFailure, charge, cooldown, digest, evaluate, hour, newCode, nonce, ttl, type Budget, type Challenge, type Purpose } from "./code-policy"

const secret = () => process.env.AUTH_OTP_SECRET || process.env.FIREBASE_PRIVATE_KEY || ""
const docs = () => getAdminDb().collection("authEmailChallenges")
const budgets = () => getAdminDb().collection("authEmailBudgets")
const mailbox = (email: string) => digest(secret(), "email", email)
const useCosmos = () => Boolean(process.env.COSMOS_ENDPOINT || process.env.COSMOS_KEY)

export async function reserve(email: string, purpose: Purpose, req: Request) {
  const code = newCode()
  const id = nonce()
  const key = mailbox(email)
  // Hosts without a trusted source header still enforce the per-mailbox budget.
  const ip = process.env.VERCEL === "1" && req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
  const source = ip ? digest(secret(), "source", ip) : null
  const challenge = { purpose, id, attempts: 0, proof: digest(secret(), id, code), expires: Date.now() + ttl }
  if (useCosmos()) {
    const { reserveCosmos } = await import("./cosmos-codes")
    await reserveCosmos(key, source, challenge)
    return { id, code }
  }
  const emailRef = budgets().doc(key)
  const ipRef = source ? budgets().doc(source) : null
  const ref = docs().doc(key)
  await getAdminDb().runTransaction(async tx => {
    const [address, origin] = await tx.getAll(emailRef, ...(ipRef ? [ipRef] : []))
    const now = Date.now()
    const a = charge(address.data() as Budget | undefined, now, 5, cooldown * 1000)
    if (ipRef) tx.set(ipRef, { ...charge(origin.data() as Budget | undefined, now, 40, 0), deleteAfter: new Date(now + hour) })
    tx.set(emailRef, { ...a, deleteAfter: new Date(now + hour) })
    tx.set(ref, { ...challenge, deleteAfter: new Date(challenge.expires) })
  })
  return { id, code }
}

export async function consume(email: string, id: string, code: unknown, purpose: Purpose) {
  const invalid = () => new AuthFailure("That code is invalid or has expired. Please try again.")
  if (!/^[a-f0-9]{64}$/.test(id) || typeof code !== "string" || !/^\d{6}$/.test(code)) throw invalid()
  if (useCosmos()) {
    const { consumeCosmos } = await import("./cosmos-codes")
    if (!await consumeCosmos(mailbox(email), id, purpose, digest(secret(), id, code))) throw invalid()
    return
  }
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
