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
  if (!ok) throw invalid()
}

async function updateChallenge(key: string, update: (challenge?: Challenge) => Challenge | null) {
  if (useCosmos()) {
    const { updateCosmosChallenge } = await import("./cosmos-codes")
    return updateCosmosChallenge(key, update)
  }
  const ref = docs().doc(key)
  await getAdminDb().runTransaction(async tx => {
    const next = update((await tx.get(ref)).data() as Challenge | undefined)
    if (next) tx.set(ref, { ...next, deleteAfter: new Date(next.expires) })
    else tx.delete(ref)
  })
}

/** Only the lease owner may publish a credential. An interrupted request leaves a bounded lease. */
export async function redeem<T>(email: string, id: string, code: unknown, purpose: Purpose, issue: () => Promise<T>) {
  const invalid = () => new AuthFailure("That code is invalid or has expired. Use the most recent email.")
  if (!/^[a-f0-9]{64}$/.test(id) || typeof code !== "string" || !/^\d{6}$/.test(code)) throw invalid()
  const key = mailbox(email), proof = digest(secret(), id, code), owner = nonce()
  let accepted = false
  await updateChallenge(key, challenge => {
    const now = Date.now()
    if (!challenge || challenge.id !== id || challenge.purpose !== purpose) throw new AuthFailure("This verification request is no longer active. Request a new code.",409)
    if (challenge.attempts >= 5) throw new AuthFailure("Too many incorrect attempts. Request a new code.",429)
    const decision = evaluate(challenge, id, purpose, proof, now)
    if (!challenge || decision === "inactive") throw invalid()
    if (challenge.lease && challenge.lease.until > now) throw new AuthFailure("Verification is already in progress. Please wait.", 409)
    accepted = decision === "consume"
    return accepted ? { ...challenge, lease: { owner, until: now + 60000 } } : { ...challenge, attempts: challenge.attempts + 1 }
  })
  if (!accepted) throw invalid()
  const settle = (consume: boolean) => updateChallenge(key, current => {
    if (current?.id !== id || current.lease?.owner !== owner) throw new AuthFailure("A newer verification request replaced this one.", 409)
    return consume ? null : { ...current, lease: null }
  })
  let result: T
  try { result = await issue() } catch (error) { await settle(false); throw error }
  await settle(true)
  return result
}
