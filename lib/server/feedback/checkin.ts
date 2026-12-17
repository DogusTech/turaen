import { randomUUID } from "node:crypto"
import { setTimeout as pause } from "node:timers/promises"
import type { Auth } from "firebase-admin/auth"
import type { Firestore } from "firebase-admin/firestore"
import { DAY, digest, eligible, message, normalize, settings, templateCount, unsubscribeToken } from "./message"

export const root = (db: Firestore) => db.collection("feedbackCampaigns").doc("founder-checkin-v1")
type Policy = ReturnType<typeof settings>
type Mail = ReturnType<typeof message>
type Send = (mail: Mail) => Promise<{ accepted: unknown[]; rejected?: unknown[] }>
export type WindowEntry = { at: number; id: string }
type Cursor = { token: string | null; offset: number }
const beginning: Cursor = { token: null, offset: 0 }

async function boundedSend(send: Send, mail: Mail) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([send(mail), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error("SMTP outcome unknown")), 10_000)
    })])
  } finally { clearTimeout(timer) }
}

export async function suppress(db: Firestore, emailId: string, uidId?: string) {
  const batch = db.batch(), list = root(db).collection("suppressed")
  for (const key of [emailId, ...(uidId ? [`uid-${uidId}`] : [])]) batch.set(list.doc(key), { suppressed: true }, { merge: true })
  await batch.commit()
}

async function claim(db: Firestore, uid: string, email: string, policy: Policy, dry: boolean, deadline: number, simulated: number) {
  const campaign = root(db), emailId = digest(email), uidId = digest(uid)
  const members = campaign.collection("members"), suppressed = campaign.collection("suppressed")
  const member = members.doc(emailId), identity = members.doc(`uid-${uidId}`)
  const attempt = campaign.collection("attempts").doc(randomUUID())
  return db.runTransaction(async tx => {
    const [a, b, c, d, meta] = await tx.getAll(member, identity, suppressed.doc(emailId), suppressed.doc(`uid-${uidId}`), campaign)
    const now = Date.now()
    if (now >= deadline || c.exists || d.exists) return null
    const recent = [a.data(), b.data()].sort((x, y) => (y?.sentAt ?? 0) - (x?.sentAt ?? 0))
    if (recent.some(r => r?.held || (r?.sentAt && now - r.sentAt < policy.cooldown))) return null
    const window: WindowEntry[] = (meta.get("window") ?? []).filter((e: WindowEntry) => e.at > now - DAY)
    if (window.length + simulated >= policy.daily || window.filter(e => e.at > now - 3600_000).length + simulated >= 15) return null
    let index = ((recent[0]?.index ?? -1) + 1) % templateCount
    if (index === recent[1]?.index) index = (index + 1) % templateCount
    if (!dry) {
      if (!meta.get("importReady")) throw Error("Import required")
      for (const doc of [member, identity]) tx.set(doc, { held: attempt.id }, { merge: true })
      tx.create(attempt, { emailId, uidId, at: now, index, status: "sending" })
      tx.set(campaign, { window: [...window, { at: now, id: attempt.id }] }, { merge: true })
    }
    return { index, member, identity, attempt, emailId, uidId }
  })
}

export async function runCheckin(auth: Pick<Auth, "listUsers" | "getUser">, db: Firestore, policy: Policy,
  requestDry: boolean, prepareSender: () => Send) {
  const dry = requestDry || !policy.enabled, start = Date.now(), deadline = start + 36_000
  const campaign = root(db), day = new Date(start).toISOString().slice(0, 10)
  const result = { dryRun: dry, scanned: 0, selected: 0, sent: 0, held: 0, skippedRun: false, scanComplete: false }
  let send: Send | undefined
  if (!dry) {
    unsubscribeToken("0".repeat(64), "0".repeat(64)) // Validate before reserving any delivery.
    send = prepareSender()
  }
  const initial = await db.runTransaction(async tx => {
    const snapshot = await tx.get(campaign)
    if (!dry) {
      if (!snapshot.get("importReady")) throw Error("Import required")
      if (snapshot.get("runDay") === day || snapshot.get("lockUntil") > start) return null
      tx.set(campaign, { runDay: day, lockUntil: start + 120_000 }, { merge: true })
    }
    return (snapshot.get("cursor") ?? beginning) as Cursor
  })
  if (!initial) return { ...result, skippedRun: true }
  let cursor = initial
  const seen = new Set<string>()
  outer: while (Date.now() < deadline && result.selected < policy.perRun) {
    const page = await auth.listUsers(100, cursor.token ?? undefined)
    for (let i = cursor.offset; i < page.users.length; i++) {
      if (Date.now() >= deadline || result.selected >= policy.perRun) break outer
      const user = page.users[i], email = normalize(user.email)
      cursor = { token: cursor.token, offset: i + 1 }
      result.scanned++
      if (!eligible(user, policy.includeUnverified) || seen.has(email)) continue
      seen.add(email)
      if (!dry) {
        let current
        try { current = await auth.getUser(user.uid) } catch (error) {
          if ((error as { code?: string }).code === "auth/user-not-found") continue
          throw error
        }
        if (!eligible(current, policy.includeUnverified) || normalize(current.email) !== email) continue
      }
      const slot = await claim(db, user.uid, email, policy, dry, deadline, dry ? result.selected : 0)
      if (!slot) continue
      result.selected++
      if (dry) continue
      let accepted = false
      try {
        const info = await boundedSend(send!, message(email, slot.index, unsubscribeToken(slot.emailId, slot.uidId)))
        accepted = info.accepted.length === 1 && normalize(String(info.accepted[0])) === email && !info.rejected?.length
      } catch { /* SMTP may have accepted the message; retain both holds. */ }
      const batch = db.batch(), at = Date.now()
      batch.update(slot.attempt, { status: accepted ? "sent" : "held", finishedAt: at })
      if (accepted) for (const doc of [slot.member, slot.identity]) batch.set(doc, { held: null, index: slot.index, sentAt: at }, { merge: true })
      await batch.commit()
      if (!accepted) { result.held++; break outer }
      result.sent++
      if (result.sent < policy.perRun) await pause(300)
    }
    cursor = page.pageToken ? { token: page.pageToken, offset: 0 } : beginning
    if (!page.pageToken) { result.scanComplete = true; break }
  }
  if (!dry) await campaign.set({ cursor, lockUntil: 0 }, { merge: true })
  return result
}
