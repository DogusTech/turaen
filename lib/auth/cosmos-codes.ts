import "server-only"
import { createItem, findItem, replaceItem } from "@/lib/server/azure/session-store"
import { AuthFailure, charge, cooldown, evaluate, hour, type Budget, type Challenge, type Purpose } from "./code-policy"

type State = { budget?: Budget; challenge?: Challenge | null }

// A mailbox's challenge and budget share one conditional write. Two serverless
// instances cannot both redeem a code or roll back each other's failed attempts.
async function mutate(key: string, update: (current: State) => State) {
  const owner = `auth-code-${key}`
  for (let attempt = 0; attempt < 6; attempt++) {
    const current = await findItem(owner, key)
    const next = update(current ?? {})
    const item = { ...next, pk: owner, sessionId: key, id: key, kind: "email-auth", ttl: hour / 1000 }
    if (current ? await replaceItem(item, current._etag) : await createItem(item)) return
  }
  throw new AuthFailure("Email verification is busy. Please try again in a moment.", 503, 2)
}

export async function reserveCosmos(key: string, source: string | null, challenge: Challenge) {
  if (source) await mutate(source, state => ({ budget: charge(state.budget, Date.now(), 40, 0) }))
  await mutate(key, state => ({ budget: charge(state.budget, Date.now(), 5, cooldown * 1000), challenge }))
}

export async function consumeCosmos(key: string, id: string, purpose: Purpose, proof: string) {
  let accepted = false
  await mutate(key, state => {
    const challenge = state.challenge
    const result = evaluate(challenge ?? undefined, id, purpose, proof, Date.now())
    if (!challenge || result === "inactive") throw new AuthFailure("That code is invalid or has expired. Please try again.")
    accepted = result === "consume"
    return { budget: state.budget, challenge: accepted ? null : { ...challenge, attempts: challenge.attempts + 1 } }
  })
  return accepted
}

export async function updateCosmosChallenge(key: string, update: (challenge?: Challenge) => Challenge | null) {
  await mutate(key, state => ({ budget: state.budget, challenge: update(state.challenge ?? undefined) }))
}
