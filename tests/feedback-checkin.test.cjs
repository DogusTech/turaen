const { test } = require("node:test")
const assert = require("node:assert/strict")
require("tsx/cjs")
const { DAY, digest, settings, eligible, message, unsubscribeToken, verifyToken } = require("../lib/server/feedback/message.ts")
const { runCheckin, root, suppress } = require("../lib/server/feedback/checkin.ts")
const secret = "a".repeat(32)
process.env.FEEDBACK_UNSUBSCRIBE_SECRET = secret
const member = (email, uid = email) => ({ email, uid, disabled: false, emailVerified: true, providerData: [{ providerId: "password" }] })

// Model Firestore's serialized transaction commit and atomic batches without credentials.
function fixture(users) {
  const data = new Map()
  const snap = ref => ({ ref, exists: data.has(ref.path), get: k => data.get(ref.path)?.[k], data: () => data.get(ref.path) })
  const coll = prefix => ({ doc: key => ref(`${prefix}/${key}`) })
  const ref = path => ({ path, id: path.split("/").pop(), collection: k => coll(`${path}/${k}`),
    set: async obj => data.set(path, { ...data.get(path), ...obj }) })
  function batch() {
    const writes = []
    return { get: async r => snap(r), getAll: async (...rs) => rs.map(snap),
      create: (r, v) => { assert.ok(!data.has(r.path)); writes.push([r.path, v]) },
      set: (r, v) => writes.push([r.path, v]), update: (r, v) => writes.push([r.path, v]),
      commit: async () => { for (const [k, v] of writes) data.set(k, { ...data.get(k), ...v }) } }
  }
  let tail = Promise.resolve()
  const db = { collection: coll, batch, runTransaction: fn => {
    const work = tail.then(async () => { const tx = batch(); const v = await fn(tx); await tx.commit(); return v })
    tail = work.catch(() => {}); return work
  } }
  const auth = { listUsers: async (_, token) => {
    const i = Number(token || 0)
    return { users: users.slice(i, i + 1), pageToken: i + 1 < users.length ? String(i + 1) : undefined }
  }, getUser: async uid => users.find(u => u.uid === uid) }
  const sent = []
  const prepare = () => async mail => { sent.push(mail); return { accepted: mail.to } }
  return { data, db, auth, sent, prepare, campaign: root(db) }
}
const live = { ...settings({}), enabled: true, perRun: 1 }
test("migration preserves holds, quotas and suppressions; incomplete or inconsistent imports cannot open the gate", async () => {
  const { parseLedger, applyImport } = require("../scripts/import-feedback.cjs")
  const f = fixture([]), now = new Date().toISOString()
  const record = { email: "one@example.org", uid: "id1", at: now, sentAt: now, key: "one", status: "sent", preview: false }
  const ledger = { project: "fixture", auditedAt: now, campaign: "founder-feedback-2026-12", recipients: [record], attempts: [record,
    { ...record, email: "two@example.org", uid: "id2", key: "two", status: "sending" },
    { ...record, email: "dogus.yilmaz@turaen.com", uid: null, key: "three", preview: true }] }
  assert.throws(() => parseLedger(ledger, "other"))
  assert.throws(() => parseLedger({ ...ledger, attempts: [] }, "fixture"))
  const attempts = parseLedger(ledger, "fixture"), blocked = new Set(["stop@example.org"])
  await assert.rejects(applyImport(f.db, { getUserByEmail: async () => { throw Error("unavailable") } }, blocked, attempts, true))
  assert.equal(f.data.get(f.campaign.path)?.importReady, undefined)
  for (let i = 0; i < 2; i++) await applyImport(f.db, { getUserByEmail: async () => ({ uid: "stop" }) }, blocked, attempts, true)
  assert.equal(f.data.get(f.campaign.path).window.length, 3)
  assert.equal(f.data.get(f.campaign.path).importReady, true)
  const stored = (collection, key) => f.data.get(f.campaign.collection(collection).doc(key).path)
  assert.equal(stored("members", digest(record.email)).sentAt, Date.parse(now))
  assert.ok(stored("members", `uid-${digest("id2")}`).held)
  assert.equal(stored("members", digest("dogus.yilmaz@turaen.com")), undefined)
  assert.ok(stored("suppressed", `uid-${digest("stop")}`).suppressed)
})
test("eligibility defaults to verified users only; SMTP notes have four distinct subjects and signed one-click links", () => {
  for (const u of [member(undefined), member("bad"), member("DOGUS.YILMAZ@TURAEN.COM"), { ...member("u@example.org"), disabled: true },
    { ...member("u@example.org"), emailVerified: false }]) assert.equal(eligible(u, false), false)
  assert.ok(eligible({ ...member("u@example.org"), emailVerified: false }, true))
  const a = digest("addr"), b = digest("uid"), token = unsubscribeToken(a, b)
  assert.deepEqual(verifyToken(token), { emailId: a, uidId: b })
  assert.equal(verifyToken(token.replace(a, b)), null)
  assert.equal(verifyToken(token + "x"), null)
  const notes = [0,1,2,3].map(i => message("u@example.org", i, token))
  assert.equal(new Set(notes.map(m => m.subject)).size, 4)
  for (const m of notes) {
    assert.equal(m.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click")
    assert.ok(m.headers["List-Unsubscribe"].includes(token))
    assert.doesNotMatch(m.html, /<img|@import|\u2014/)
    assert.match(m.text, /reply with 'unsubscribe'/)
  }
  assert.throws(() => settings({ FEEDBACK_COOLDOWN_DAYS: "2" }))
})
test("email-code users do not need a linked provider, but still need a verified mailbox by default", () => {
  const custom = { ...member(" User@example.org ", "otp-user"), providerData: [] }
  const policy = settings({ INCLUDE_UNVERIFIED: "false" })
  assert.equal(eligible(custom, policy.includeUnverified), true)
  assert.equal(eligible({ ...custom, email: undefined, emailVerified: false }, true), false)
  assert.equal(eligible({ ...custom, emailVerified: false }, policy.includeUnverified), false)
})
test("default and explicit dry runs paginate, deduplicate and respect suppression without writes or SMTP", async () => {
  const f = fixture([member("one@example.org"), member(" ONE@example.org ", "duplicate"), member("no@example.org")])
  await suppress(f.db, digest("no@example.org"))
  const before = JSON.stringify([...f.data])
  for (const [config, force] of [[settings({}), false], [{ ...live, perRun: 5 }, true]]) {
    const result = await runCheckin(f.auth, f.db, config, force, () => assert.fail("SMTP prepared"))
    assert.equal(result.scanned, 3)
    assert.equal(result.selected, 1)
    assert.equal(result.sent, 0)
    assert.equal(JSON.stringify([...f.data]), before)
  }
})
test("overlapping cron runs send once; imported/recent recipients cool down, then rotate", async () => {
  const user = member("one@example.org"), f = fixture([user])
  await f.campaign.set({ importReady: true })
  const doc = f.campaign.collection("members").doc(digest(user.email))
  await doc.set({ sentAt: Date.now(), index: 0 })
  const run = () => runCheckin(f.auth, f.db, live, false, f.prepare)
  assert.equal((await run()).sent, 0)
  await doc.set({ sentAt: Date.now() - 15 * DAY })
  await f.campaign.set({ runDay: null })
  const results = await Promise.all([run(), run()])
  assert.equal(results.filter(r => r.skippedRun).length, 1)
  assert.equal(f.sent.length, 1)
  assert.equal(f.sent[0].subject, message(user.email, 1, "fixture").subject)
})
test("no dispatch before import; rolling daily cap counts attempts and releases expired capacity", async () => {
  const f = fixture([member("one@example.org")])
  const run = () => runCheckin(f.auth, f.db, { ...live, daily: 1 }, false, f.prepare)
  await assert.rejects(run, /Import required/)
  await f.campaign.set({ importReady: true, window: [{ id: "legacy", at: Date.now() - DAY + 60000 }] })
  assert.equal((await run()).sent, 0)
  await f.campaign.set({ runDay: null, window: [{ id: "legacy", at: Date.now() - DAY }] })
  assert.equal((await run()).sent, 1)
})
test("an ambiguous SMTP result holds both uid and normalized email, even on a later run", async () => {
  const users = [member("one@example.org", "same-uid")], f = fixture(users)
  await f.campaign.set({ importReady: true })
  const result = await runCheckin(f.auth, f.db, live, false, () => async () => { throw Error("private SMTP details") })
  assert.equal(result.held, 1)
  await f.campaign.set({ runDay: null, cursor: { token: null, offset: 0 } })
  users.push(member("ONE@example.org", "different-uid"))
  users[0].email = "changed@example.org"
  assert.equal((await runCheckin(f.auth, f.db, live, false, f.prepare)).sent, 0)
  assert.doesNotMatch(JSON.stringify([...f.data]), /private SMTP details|@example.org/)
})

test("signed unsubscribe GET is inert, forged POST is rejected, and repeated one-click POSTs suppress both identities", async t => {
  const f = fixture([]), Module = require("node:module"), original = Module._load
  const stub = t.mock.method(Module, "_load", function (name, ...args) {
    if (name === "@/lib/firebase-admin") return { getAdminDb: () => f.db }
    return original.call(this, name, ...args)
  })
  const route = require("../app/api/email/unsubscribe/route.ts")
  stub.mock.restore()
  const eid = digest("user@example.org"), uid = digest("user-id")
  const url = `https://turaen.com/api/email/unsubscribe?token=${unsubscribeToken(eid, uid)}`
  assert.match(await (await route.GET(new Request(url))).text(), /<form method="post">/)
  assert.equal((await route.GET(new Request(url, { method: "HEAD" }))).status, 200)
  assert.equal((await route.POST(new Request(url + "x", { method: "POST" }))).status, 400)
  assert.equal(f.data.size, 0)
  for (let i = 0; i < 2; i++) assert.equal((await route.POST(new Request(url, { method: "POST", body: "List-Unsubscribe=One-Click" }))).status, 200)
  assert.equal(f.data.size, 2)
  assert.ok([...f.data.keys()].some(k => k.endsWith(`/uid-${uid}`)))
})
