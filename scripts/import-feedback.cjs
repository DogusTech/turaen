// Run with node --import tsx. No addresses, token strings or provider errors in output.
const fs = require("node:fs")
const path = require("node:path")
const { exclusions, projectAuth, sender } = require("./feedback-campaign.cjs")
const { digest, DAY, normalize, validEmail } = require("../lib/server/feedback/message.ts")
const { root, suppress } = require("../lib/server/feedback/checkin.ts")

async function importLocal(args) {
  if (args.length > 1 || (args.length && !["--dry-run", "--apply", "--suppress-only"].includes(args[0]))) throw Error()
  const apply = args[0] === "--apply", only = args[0] === "--suppress-only"
  const blocked = exclusions()
  const ledger = only ? null : JSON.parse(fs.readFileSync(path.join(__dirname, "..", ".feedback-campaign", "tracking.json"), "utf8"))
  const attempts = only ? [] : parseLedger(ledger, process.env.FIREBASE_PROJECT_ID)
  const summary = { suppressed: blocked.size, sent: attempts.filter(a => !a.preview && a.status === "sent").length,
    held: attempts.filter(a => !a.preview && a.status !== "sent").length, previews: attempts.filter(a => a.preview).length }
  if (!apply && !only) { console.log(JSON.stringify({ dryRun: true, ...summary })); return }
  if (!process.env.FIREBASE_PROJECT_ID?.trim()) throw Error()
  const auth = projectAuth()
  await applyImport(require("firebase-admin/firestore").getFirestore(auth.app), auth, blocked, attempts, apply)
  console.log(JSON.stringify({ applied: true, ...summary }))
}
function parseLedger(ledger, project) {
  if (!ledger?.auditedAt || ledger.campaign !== "founder-feedback-2026-12" || !ledger.project ||
      ledger.project !== project || !Array.isArray(ledger.attempts) || !Array.isArray(ledger.recipients)) throw Error()
  const attempts = (ledger?.attempts || []).map(a => {
    const email = normalize(a.email), at = Date.parse(a.at), sentAt = Date.parse(a.sentAt)
    if (!validEmail(email) || !Number.isFinite(at) || !a.key || !["sending", "sent", "failed"].includes(a.status) ||
      (a.status === "sent" && !Number.isFinite(sentAt)) || typeof a.preview !== "boolean" ||
      (a.preview ? email !== sender : !a.uid)) throw Error()
    return { emailId: digest(email), uidId: a.uid ? digest(a.uid) : null, at, sentAt, id: `legacy-${digest(a.key)}`, status: a.status, preview: a.preview }
  })
  for (const r of ledger?.recipients ?? []) {
    if (r.status !== "pending" && !attempts.some(a => !a.preview && a.emailId === digest(normalize(r.email)) && a.status === r.status)) throw Error()
  }
  if (new Set(attempts.map(a => a.id)).size !== attempts.length) throw Error()
  return attempts
}
async function applyImport(db, auth, blocked, attempts, apply) {
  const campaign = root(db)
  for (const email of blocked) {
    await suppress(db, digest(email))
    let user
    try { user = await auth.getUserByEmail(email) } catch (err) { if (err.code !== "auth/user-not-found") throw err }
    if (user) await suppress(db, digest(email), digest(user.uid))
  }
  for (const a of attempts) {
    const doc = campaign.collection("attempts").doc(a.id)
    await db.runTransaction(async tx => {
      if ((await tx.get(doc)).exists) return
      const meta = await tx.get(campaign)
      const members = a.preview ? [] : await tx.getAll(...[a.emailId, `uid-${a.uidId}`].map(k => campaign.collection("members").doc(k)))
      for (const m of members) {
        if (a.status !== "sent") tx.set(m.ref, { held: a.id }, { merge: true })
        else if ((m.get("sentAt") ?? 0) < a.sentAt) tx.set(m.ref, { sentAt: a.sentAt, index: 0 }, { merge: true })
      }
      tx.create(doc, { at: a.at, emailId: a.emailId, uidId: a.uidId, preview: a.preview, status: a.status === "sent" ? "sent" : "held", index: 0 })
      if (Date.now() - a.at < DAY) tx.set(campaign, { window: [...(meta.get("window") ?? []).filter(w => Date.now() - w.at < DAY), { at: a.at, id: a.id }] }, { merge: true })
    })
  }
  if (apply) await campaign.set({ importReady: true }, { merge: true })
}
module.exports = { parseLedger, applyImport }
if (require.main === module) importLocal(process.argv.slice(2)).catch(() => {
  console.error("Import failed. Check flags, local exclusions, complete ledger, matching Firebase project and credentials. No automatic sends.")
  process.exitCode = 1
})
