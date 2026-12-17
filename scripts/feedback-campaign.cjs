// Run from a single persistent worktree. Never copy a queue to a second sending machine.
const fs = require("node:fs")
const path = require("node:path")
const { randomUUID, randomInt } = require("node:crypto")
const { setTimeout: sleep } = require("node:timers/promises")
const { z } = require("zod")

const dir = path.resolve(__dirname, "..", ".feedback-campaign")
const ledger = path.join(dir, "tracking.json")
const suppressionFile = path.join(dir, "exclusions.txt")
const { sender, zohoMailer } = require("../lib/email/zoho.cjs")
const campaign = "founder-feedback-2026-12"
const subjects = ["How did Turaen feel on your project?", "What would make you open Turaen again?"]
const intro = "I’m Doğuş, the developer behind Turaen. I’d like to know how it felt to use it on your machine."
const questions = [
  "Did you enjoy using Turaen? What clicked for you or felt surprisingly good?",
  "Where did you hit friction, a bug, or a confusing step? It could be setup, the Windows app, Ollama, or a particular workflow.",
  "Would you open Turaen again for a real project? If not, what’s the single biggest blocker?",
]
const closing = "Even a one-line reply to any of these helps a lot."
const footer = "If you prefer not to receive short product notes from me, just reply with 'unsubscribe' and I will remove you immediately."
const signature = ["Doğuş Yılmaz", "Founder, Aeternexus, Inc.", "turaen.com"]
const text = ["Hi,", intro, questions.map((q, i) => `${i + 1}. ${q}`).join("\n\n"), closing, signature.join("\n"), footer].join("\n\n")
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Turaen feedback</title></head>
<body style="margin:0;background:#fafafa;color:#171717;font:16px/1.55 Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fafafa"><tr><td align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="560"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #e5e5e5;border-radius:12px"><tr><td style="padding:26px 24px">
<p style="font-size:18px;font-weight:650;margin:0 0 28px">Turaen</p>
<p>Hi,</p><p>${intro}</p><ol style="padding-left:24px">${questions.map(q => `<li style="margin-bottom:12px">${q}</li>`).join("")}</ol>
<p>${closing}</p><p style="margin:24px 0">${signature.join("<br>")}</p>
<p style="border-top:1px solid #e5e5e5;padding-top:16px;color:#525252;font-size:13px">${footer}</p>
</td></tr></table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`

class Stop extends Error {}
const stop = msg => { throw new Stop(msg) }
const normalize = value => String(value || "").trim().toLowerCase()
const valid = value => value.length <= 254 && z.string().email().safeParse(value).success
function exclusions() {
  if (!fs.existsSync(suppressionFile)) stop("Missing .feedback-campaign/exclusions.txt. Supply the complete test and opt-out list before auditing.")
  const addresses = new Set([sender])
  for (const [index, raw] of fs.readFileSync(suppressionFile, "utf8").split(/\r?\n/).entries()) {
    const email = normalize(raw)
    if (!email || email.startsWith("#")) continue
    if (!valid(email)) stop(`Invalid exclusion on line ${index + 1}; fix the list before proceeding.`)
    addresses.add(email)
  }
  return addresses
}
function filter(user, excluded) {
  const email = normalize(user.email)
  if (user.disabled) return "disabled"
  if (!user.providerData?.length && !email && !user.phoneNumber) return "anonymous"
  if (!email) return "missingEmail"
  if (!valid(email)) return "invalidEmail"
  if (!user.emailVerified) return "unverified"
  if (excluded.has(email)) return "excluded"
  return null
}
function projectAuth() {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim()
  if (!projectId) stop("Set the intended production FIREBASE_PROJECT_ID and configure Firebase Admin or application default credentials locally.")
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim()
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim().replace(/^["']|["']$/g, "").replace(/\\n/g, "\n")
  if (!!clientEmail !== !!privateKey) stop("Incomplete Firebase Admin service account configuration.")
  const { initializeApp, cert, applicationDefault } = require("firebase-admin/app")
  return require("firebase-admin/auth").getAuth(initializeApp({
    projectId, credential: clientEmail ? cert({ projectId, clientEmail, privateKey }) : applicationDefault(),
  }))
}
function save(state) {
  const tmp = `${ledger}.${randomUUID()}.tmp`
  const fd = fs.openSync(tmp, "wx", 0o600)
  try { fs.writeFileSync(fd, JSON.stringify(state, null, 2)); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
  fs.renameSync(tmp, ledger)
}
function fresh() {
  return { campaign, project: null, auditedAt: null, recipients: [], attempts: [] }
}
async function audit(auth, state, excluded) {
  const counts = { total: 0, disabled: 0, anonymous: 0, missingEmail: 0, invalidEmail: 0, unverified: 0, excluded: 0, duplicate: 0, eligible: 0 }
  const seen = new Set(), records = new Map(state.recipients.map(r => [r.email, r]))
  for (const row of records.values()) row.eligible = false
  let pageToken
  do {
    const page = await auth.listUsers(1000, pageToken)
    for (const user of page.users) {
      counts.total++
      const email = normalize(user.email)
      const reason = filter(user, excluded)
      if (reason) { counts[reason]++; continue }
      if (seen.has(email)) { counts.duplicate++; continue }
      seen.add(email)
      counts.eligible++
      const row = records.get(email) || { email, status: "pending", sentAt: null, batchId: null, error: null }
      Object.assign(row, { eligible: true, uid: user.uid })
      records.set(email, row)
    }
    pageToken = page.pageToken
  } while (pageToken)
  state.recipients = Array.from(records.values())
  state.auditedAt = new Date().toISOString()
  state.counts = counts
  return counts
}
function remaining(state, now = Date.now()) {
  const count = window => state.attempts.filter(a => now - Date.parse(a.at) < window).length
  return Math.max(0, Math.min(15 - count(3600_000), 25 - count(86400_000)))
}
function candidates(state, excluded) {
  const used = state.attempts.filter(a => !a.preview)
  const emails = new Set(used.map(a => a.email)), uids = new Set(used.map(a => a.uid))
  return state.recipients.filter(r => r.eligible && r.status === "pending" && !excluded.has(r.email) && !emails.has(r.email) && !uids.has(r.uid))
}
async function deliver(state, row, preview, batchId, mailer, persist = save) {
  const email = preview ? sender : row.email
  const key = `${campaign}/${randomUUID()}`
  const attempt = { email, uid: row?.uid ?? null, at: new Date().toISOString(), batchId, preview, key, status: "sending" }
  state.attempts.push(attempt)
  if (row) Object.assign(row, { status: "sending", batchId })
  persist(state) // An interrupted request is held for reconciliation, never replayed.
  let accepted = false
  try {
    const info = await mailer.transport.sendMail({ from: mailer.from, replyTo: mailer.from, to: [email],
      subject: `${preview ? "[Preview] " : ""}${subjects[0]}`, html, text })
    accepted = info.accepted?.length === 1 && normalize(info.accepted[0]) === email && !info.rejected?.length
    if (accepted) attempt.providerId = info.messageId
  } catch { /* Delivery outcome is unknown. Never retry automatically. */ }
  attempt.status = accepted ? "sent" : "failed"
  const result = { status: attempt.status, sentAt: accepted ? new Date().toISOString() : null, error: accepted ? null : "acceptance_not_confirmed" }
  Object.assign(attempt, result)
  if (row) Object.assign(row, result)
  persist(state)
  if (!accepted) stop("Provider acceptance not confirmed. Batch stopped; reconcile this held attempt before any manual retry.")
}
async function main(args) {
  const [cmd, ...opts] = args
  if (!["preview", "audit", "test", "send"].includes(cmd)) stop("Choose preview, audit, test, or send --dry-run --limit N.")
  let limit = 10, dry = false, approved = false
  for (let i = 0; i < opts.length; i++) {
    if (cmd === "send" && opts[i] === "--limit" && /^(?:[1-9]|10)$/.test(opts[i + 1])) limit = Number(opts[++i])
    else if (cmd === "send" && opts[i] === "--dry-run") dry = true
    else if (cmd === "send" && opts[i] === "--approve-batch") approved = true
    else stop("Invalid option. Batch limit must be an integer from 1 to 10. No recipient overrides are accepted.")
  }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (cmd === "preview") {
    fs.writeFileSync(path.join(dir, "preview.html"), html, { mode: 0o600 })
    fs.writeFileSync(path.join(dir, "preview.txt"), text, { mode: 0o600 })
    console.log("Saved .feedback-campaign/preview.html and preview.txt. No sending.")
    return
  }
  if (cmd === "send" && !dry && !approved) stop("Live batches require explicit approval. Use --dry-run to inspect without sending.")
  // Exclusive process lock. Do not remove a stale lock until outstanding sends are reconciled.
  const lock = path.join(dir, "campaign.lock")
  try { fs.writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 }) }
  catch (err) { if (err.code === "EEXIST") stop("Campaign is locked. Check the active process or reconcile interrupted work."); throw err }
  try {
    const state = fs.existsSync(ledger) ? JSON.parse(fs.readFileSync(ledger, "utf8")) : fresh()
    if (state.campaign !== campaign || !Array.isArray(state.attempts) || !Array.isArray(state.recipients)) stop("Invalid campaign ledger. Restore it; do not reset it.")
    if (cmd === "send" && !state.auditedAt) stop("A successful production audit is required before selecting a batch.")
    let auth, excluded
    if (cmd !== "test") {
      excluded = exclusions()
      auth = projectAuth()
      if (state.project && state.project !== process.env.FIREBASE_PROJECT_ID.trim()) stop("Firebase project does not match the ledger.")
      if (cmd === "audit") {
        state.project = process.env.FIREBASE_PROJECT_ID.trim()
        const counts = await audit(auth, state, excluded)
        save(state)
        console.log(JSON.stringify(counts))
        return
      }
    }
    const rows = cmd === "test" ? [null] : candidates(state, excluded).slice(0, Math.min(limit, remaining(state)))
    if (dry) { console.log(`Dry run: ${rows.length} selected. No sends or ledger changes.`); return }
    if (!rows.length || !remaining(state)) stop("No pending recipients or no remaining sending capacity.")
    const mailer = zohoMailer()
    const batchId = randomUUID()
    let sent = 0
    for (const row of rows) {
      const last = state.attempts.at(-1)
      if (last) await sleep(Math.max(0, Date.parse(last.at) + randomInt(20_000, 45_001) - Date.now()))
      if (!remaining(state)) break
      if (row) {
        const currentExclusions = exclusions()
        if (!candidates(state, currentExclusions).includes(row)) continue
        let user
        try { user = await auth.getUser(row.uid) } catch (err) { if (err.code !== "auth/user-not-found") throw err }
        if (!user || normalize(user.email) !== row.email || filter(user, currentExclusions)) {
          row.eligible = false; save(state); continue
        }
      }
      await deliver(state, row, cmd === "test", batchId, mailer)
      sent++
    }
    console.log(`Provider accepted ${sent} individual message(s).`)
  } finally { fs.unlinkSync(lock) }
}
if (require.main === module) main(process.argv.slice(2)).catch(err => {
  console.error(err instanceof Stop ? err.message : "Operation failed. Check Firebase access, local files and provider configuration. No automatic retry.")
  process.exitCode = 1
})
module.exports = { audit, candidates, fresh, remaining, sender, html, text, zohoMailer, deliver, projectAuth, exclusions }
