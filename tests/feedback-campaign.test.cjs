const { test } = require("node:test")
const assert = require("node:assert/strict")
const { audit, candidates, fresh, remaining, sender, html, text, zohoMailer, deliver } = require("../scripts/feedback-campaign.cjs")

test("a paginated audit filters disjoint categories without requeueing prior attempts", async () => {
  const user = (uid, email, props) => ({ uid, email, emailVerified: true, providerData: [{ providerId: "password" }], ...props })
  const pages = [
    [user("off", "off@example.org", { disabled: true }), user("anon", null, { providerData: [] }),
      user("phone", null, { providerData: [], phoneNumber: "+1" }), user("bad", "not-an-email"),
      user("unverified", "unverified@example.org", { emailVerified: false }), user("founder", sender)],
    [user("a", "A@example.org"), user("duplicate", "a@EXAMPLE.ORG"), user("b", "b@example.org"), user("no", "no@example.org")],
  ]
  const auth = { listUsers: async (_, token) => ({ users: pages[token ? 1 : 0], pageToken: token ? undefined : "next" }) }
  const state = fresh(), excluded = new Set([sender, "no@example.org"])
  assert.deepEqual(await audit(auth, state, excluded), {
    total: 10, disabled: 1, anonymous: 1, missingEmail: 1, invalidEmail: 1, unverified: 1, excluded: 2, duplicate: 1, eligible: 2,
  })
  state.attempts.push({ email: "old-address@example.org", uid: "a", status: "sending" })
  state.recipients.find(r => r.uid === "b").status = "sent"
  await audit(auth, state, excluded)
  assert.deepEqual(candidates(state, excluded), [])
  assert.equal(state.recipients.length, 2)
})

test("preview and unresolved attempts consume the rolling hour and day budgets", () => {
  const state = fresh(), now = Date.now()
  const entries = (n, age) => Array.from({ length: n }, () => ({ at: new Date(now - age).toISOString(), preview: true, status: "sending" }))
  state.attempts = [...entries(14, 1), ...entries(10, 3600_000), ...entries(2, 86400_000)]
  assert.equal(remaining(state, now), 1)
  state.attempts.push(...entries(1, 1))
  assert.equal(remaining(state, now), 0)
})

test("both message formats include the reply and suppression instructions without external assets", () => {
  for (const body of [text, html]) {
    assert.match(body, /one-line reply/)
    assert.match(body, /reply with 'unsubscribe'/)
    assert.equal(body.includes("\u2014"), false)
  }
  assert.doesNotMatch(html, /<img\b|https?:\/\/|<script\b/i)
})

const smtpEnv = { ZOHO_SMTP_HOST: "smtp.example.invalid", ZOHO_SMTP_USER: "login@example.invalid", ZOHO_SMTP_PASS: "fixture-only" }
test("Zoho preview uses TLS, authenticates separately from its alias and addresses only the founder", async () => {
  for (const port of ["465", "587"]) {
    const writes = [], state = fresh()
    const mailer = zohoMailer({ ...smtpEnv, ZOHO_SMTP_PORT: port, ...(port === "587" && { SENDER_EMAIL: sender }) }, options => {
      assert.equal(options.port, Number(port))
      assert.equal(options.secure, port === "465")
      assert.equal(options.requireTLS, port === "587")
      assert.equal(options.tls.rejectUnauthorized, true)
      assert.deepEqual(options.auth, { user: smtpEnv.ZOHO_SMTP_USER, pass: smtpEnv.ZOHO_SMTP_PASS })
      return { sendMail: async message => {
        assert.deepEqual(writes, ["sending"])
        assert.deepEqual(message.from, { name: "Doğuş Yılmaz", address: sender })
        assert.deepEqual(message.replyTo, message.from)
        assert.deepEqual(message.to, [sender])
        assert.ok(!message.cc && !message.bcc)
        assert.equal(message.html, html)
        assert.equal(message.text, text)
        assert.match(message.subject, /^\[Preview\]/)
        return { accepted: [sender], rejected: [], messageId: "fixture-id" }
      } }
    })
    await deliver(state, null, true, "test-batch", mailer, s => writes.push(s.attempts[0].status))
    assert.deepEqual(writes, ["sending", "sent"])
  }
})

test("invalid configuration cannot create a transport", () => {
  for (const extra of [{ ZOHO_SMTP_PORT: "25" }, { SENDER_EMAIL: "other@example.invalid" }, { ZOHO_SMTP_PASS: "" }]) {
    assert.throws(() => zohoMailer({ ...smtpEnv, ZOHO_SMTP_PORT: "587", ...extra }, () => assert.fail("created transport")), /Configure|approved campaign sender/)
  }
})

test("ambiguous or rejected SMTP results are held and never selected again", async () => {
  for (const failure of [new Error("private SMTP response"), { accepted: [], rejected: ["user@example.org"] }]) {
    const state = fresh(), row = { email: "user@example.org", uid: "user", eligible: true, status: "pending" }
    state.recipients.push(row)
    let calls = 0
    const mailer = zohoMailer({ ...smtpEnv, ZOHO_SMTP_PORT: "587" }, () => ({
      sendMail: async message => {
        calls++
        assert.deepEqual(message.to, [row.email])
        if (failure instanceof Error) throw failure
        return failure
      },
    }))
    const writes = []
    await assert.rejects(deliver(state, row, false, "batch", mailer, () => writes.push(row.status)), /not confirmed/)
    assert.deepEqual(writes, ["sending", "failed"])
    assert.equal(calls, 1)
    assert.equal(row.error, "acceptance_not_confirmed")
    assert.deepEqual(candidates(state, new Set()), [])
    assert.doesNotMatch(JSON.stringify(state), /private SMTP response|fixture-only/)
  }
})
