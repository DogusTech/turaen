// Offline integration: only the Next server-only marker, Firebase identity and HTTP boundary are substituted.
const { test } = require("node:test")
const assert = require("node:assert/strict")
const { randomUUID } = require("node:crypto")
const { gunzipSync } = require("node:zlib")
const Module = require("node:module")
require("tsx/cjs")
const load = Module._load
const background = []
Module._load = function (name, ...rest) {
  if (name === "server-only") return {}
  if (name === "next/server") return { after: work => background.push(work) }
  if (name === "@/lib/firebase-admin") return {
    getAdminAuth: () => ({
      verifyIdToken: async token => { if (!["alice", "bob"].includes(token)) throw Object.assign(Error(), { code: "auth/invalid-id-token" }); return { uid: token, email_verified:true, firebase:{sign_in_provider:"password"} } },
      verifySessionCookie: async token => { if (token !== "valid") throw Error(); return { uid: "alice", email_verified:true, firebase:{sign_in_provider:"password"} } },
    }),
    getAdminDb: () => ({ collection: () => ({ doc: () => ({ get: async () => ({ data: () => undefined }) }) }) }),
  }
  return load.call(this, name, ...rest)
}
const { workload } = require("../lib/server/azure/workloads")
const { reserve, actorKey } = require("../lib/server/azure/store")
const { providerSecret } = require("../lib/server/azure/secrets")
const { authorizedCron, pulse, pulseDiagnostic, pulseSlot } = require("../lib/server/azure/pulse")
const { GET: cronPulse } = require("../app/api/cron/azure-pulse/route")
const { scheduleTrafficPulse } = require("../lib/server/azure/traffic-pulse")
const { recordMcpTool } = require("../lib/server/azure/mcp")
const { verifiedUid } = require("../lib/server/azure/auth")
Module._load = load

test("traffic only queues one background job per 30 minutes in production", t => {
  const env = process.env.VERCEL_ENV
  t.after(() => {
    if (env == null) delete process.env.VERCEL_ENV
    else process.env.VERCEL_ENV = env
    background.length = 0
  })
  let now = Date.UTC(2026, 11, 14, 10, 23)
  t.mock.method(Date, "now", () => now)
  process.env.VERCEL_ENV = "preview"
  scheduleTrafficPulse()
  assert.equal(background.length, 0)
  process.env.VERCEL_ENV = "production"
  scheduleTrafficPulse()
  scheduleTrafficPulse()
  now += 30 * 60_000 - 1
  scheduleTrafficPulse()
  assert.equal(background.length, 1)
  now++
  scheduleTrafficPulse()
  assert.equal(background.length, 2)
})

const guid = "00000000-0000-4000-8000-000000000000"
Object.assign(process.env, {
  NODE_ENV: "production", AZURE_TENANT_ID: guid, AZURE_CLIENT_ID: guid, AZURE_CLIENT_SECRET: "test-only", VERCEL_OIDC_TOKEN: "",
  AZURE_COSMOS_DB: "testaccount", AZURE_COSMOS_DATABASE: "db", AZURE_COSMOS_CONTAINER: "data", AZURE_STORAGE_ACCOUNT: "testaccount",
  AZURE_BLOB_CONTAINER: "private", AZURE_OLLAMA_URL: "https://ollama.example.test", AZURE_SUBSCRIPTION_ID: guid,
  AZURE_RESOURCE_GROUP: "group", AZURE_VM_NAME: "vm", AZURE_VM_PUBLIC_IP: "192.0.2.1", AZURE_LOGS_WORKSPACE_ID: guid,
  AZURE_VAULT_URL: "https://testvault.vault.azure.net", AZURE_OLLAMA_MODEL: "qwen2.5-coder:3b",
  AZURE_OLLAMA_EMBED_MODEL: "test-embed", AZURE_LOGS_INGESTION_ENDPOINT: "https://test.region-1.ingest.monitor.azure.com",
  AZURE_LOGS_DCR_ID: `dcr-${"a".repeat(32)}`, AZURE_LOGS_STREAM: "Custom-TestPulse",
  AZURE_ALLOW_ENV_SECRET_FALLBACK: "false", CRON_SECRET: "test-only-cron-secret", AZURE_MCP_TELEMETRY: "true",
})
const items = new Map(), blobs = new Map(), secrets = new Map()
let generated = 0, versionReads = 0, embeddings = 0, ingests = 0, ingestDenied = false, publicBlob = false, unavailable = false
const json = (data, status = 200) => Response.json(data, { status })
global.fetch = async (raw, opts = {}) => {
  const url = new URL(raw), h = new Headers(opts.headers)
  assert.equal(opts.redirect, "error")
  if (url.hostname === "login.microsoftonline.com") return json({ access_token: "test-aad", expires_in: 3000 })
  if (url.hostname.endsWith(".vault.azure.net")) {
    const key = url.pathname.split("/").at(-1)
    secrets.set(key, (secrets.get(key) || 0) + 1)
    return key === "elevenlabs-api-key" ? json({}, 403) : json({ value: "test-gateway" })
  }
  if (url.hostname.endsWith(".documents.azure.com")) {
    assert.equal(decodeURIComponent(h.get("authorization")), "type=aad&ver=1.0&sig=test-aad")
    if (unavailable) return json({}, 429)
    const pk = JSON.parse(h.get("x-ms-documentdb-partitionkey"))[0]
    if (h.has("x-ms-documentdb-isquery")) return json({ Documents: [...items.values()].filter(x => x.pk === pk && x.kind === "pulse") })
    if (!opts.body) {
      const item = items.get(`${pk}/${url.pathname.split("/").at(-1)}`)
      return item ? json(item) : json({}, 404)
    }
    const item = JSON.parse(opts.body), key = `${pk}/${item.id}`, old = items.get(key)
    if (opts.method === "POST" && old) return json({}, 409)
    if (opts.method === "PUT" && h.get("if-match") !== old?._etag) return json({}, 412)
    items.set(key, { ...item, _etag: randomUUID() })
    return json({}, opts.method === "POST" ? 201 : 200)
  }
  if (url.hostname.endsWith(".blob.core.windows.net")) {
    if (opts.method === "HEAD") return new Response(null, { headers: publicBlob ? { "x-ms-blob-public-access": "blob" } : {} })
    if (opts.method === "PUT") {
      assert.equal(h.get("if-none-match"), "*")
      if (blobs.has(url.pathname)) return new Response(null, { status: 412, headers: { "x-ms-error-code": "ConditionNotMet" } })
      blobs.set(url.pathname, Buffer.from(opts.body))
      return new Response(null, { status: 201 })
    }
    return blobs.has(url.pathname) ? new Response(blobs.get(url.pathname)) : json({}, 404)
  }
  if (url.hostname === "ollama.example.test") {
    assert.equal(h.get("authorization"), "Bearer test-gateway")
    if (url.pathname === "/api/version") { versionReads++; return json({ version: "test" }) }
    if (url.pathname === "/api/embed") {
      embeddings++
      assert.equal(JSON.parse(opts.body).input.length, 3)
      return json({ embeddings: [[1, 0], [.9, .1], [0, 1]] })
    }
    generated++
    const body = JSON.parse(opts.body)
    assert.equal(body.messages.length, 1)
    assert.equal(body.stream, false)
    assert.equal(body.options.num_predict, 384)
    return json({ done: true, message: { content: "verified reply" } })
  }
  if (url.hostname === "management.azure.com") return url.pathname.endsWith("/instanceView")
    ? json({ statuses: [{ code: "PowerState/running" }] }) : json({ value: [{ properties: { ipAddress: "192.0.2.1" } }] })
  if (url.hostname === "api.loganalytics.azure.com") return json({ tables: [{ rows: [[0, null]] }] })
  if (url.hostname.endsWith(".ingest.monitor.azure.com")) {
    ingests++
    assert.match(url.pathname, /\/dataCollectionRules\/dcr-\w+\/streams\/Custom-TestPulse$/)
    const rows = JSON.parse(opts.body)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].EmbeddingStatus, "ok")
    assert.equal(rows[0].CpuPct, null)
    return new Response(null, { status: ingestDenied ? 403 : 204 })
  }
  throw Error("Unexpected network destination")
}
const req = (data, uid = "alice", method = "POST", search = "") => new Request(`https://turaen.test/api/azure/workload${search}`, {
  method, headers: { authorization: `Bearer ${uid}`, "content-type": "application/json" }, ...(method === "GET" ? {} : { body: JSON.stringify(data) }),
})

test("verified auth rejects foreign origins and accepts a rewritten loopback origin", async () => {
  const cookie = { cookie: "session=valid", host: "127.0.0.1:3000" }
  assert.equal(await verifiedUid(new Request("http://localhost:3000/x", { method: "POST", headers: { ...cookie, origin: "http://127.0.0.1:3000" } })), "alice")
  await assert.rejects(verifiedUid(new Request("http://localhost:3000/x", { method: "POST", headers: { ...cookie, origin: "https://other.test" } })), /Same-origin/)
})
test("inference is authenticated, consented, bounded, fail-closed and idempotent", async () => {
  const data = { requestId: randomUUID(), consent: true, prompt: "Describe unit testing." }
  assert.equal((await workload(req(data, "invalid"), "ollama")).status, 401)
  for (const bad of [{ ...data, consent: false }, { ...data, messages: [] }, { ...data, prompt: "api_key=private" }])
    assert.equal((await workload(req(bad), "ollama")).status, 400)
  process.env.AZURE_OLLAMA_MODEL = "qwen3:8b"
  const gate = await workload(req(data), "ollama")
  assert.equal(gate.status, 402)
  assert.equal((await gate.json()).upgradeTier, "pro")
  process.env.AZURE_OLLAMA_MODEL = "qwen2.5-coder:3b"
  unavailable = true
  assert.equal((await workload(req(data), "ollama")).status, 503)
  unavailable = false
  const results = await Promise.all([workload(req(data), "ollama"), workload(req(data), "ollama")])
  assert.deepEqual(results.map(x => x.status).sort(), [200, 409])
  assert.equal(generated, 1)
  assert(!JSON.stringify([...items.values()]).includes(data.prompt))
})
test("optimistic quota conflict cannot overspend", async () => {
  const results = await Promise.allSettled([reserve("quota-test", "q", 1, 10), reserve("quota-test", "q", 1, 10)])
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1)
  assert.equal(items.get("quota-test/q").used, 1)
})
test("encrypted backup is immutable, user-scoped, private and recoverable after a partial write", async () => {
  const snapshotId = randomUUID(), data = { snapshotId, cloudConsent: true, ciphertext: Buffer.alloc(20, 9).toString("base64"), iv: Buffer.alloc(12).toString("base64"), salt: Buffer.alloc(16).toString("base64") }
  assert.equal((await workload(req({ ...data, passphrase: "no" }), "snapshot")).status, 400)
  publicBlob = true
  assert.equal((await workload(req(data), "snapshot")).status, 503)
  publicBlob = false
  assert.equal((await workload(req(data), "snapshot")).status, 200)
  assert.equal((await workload(req(data), "snapshot")).status, 200)
  assert.equal((await workload(req({ ...data, iv: Buffer.alloc(12, 1).toString("base64") }), "snapshot")).status, 409)
  const get = uid => workload(req(null, uid, "GET", `?snapshotId=${snapshotId}`), "snapshot")
  assert.equal((await get("bob")).status, 404)
  assert.equal((await (await get("alice")).json()).ciphertext, data.ciphertext)
  assert(!JSON.stringify([...items.values()]).includes(data.ciphertext))
})
test("session and MCP store only bounded metadata", async () => {
  const data = { eventId: randomUUID(), execution: "local", outcome: "failed", durationMs: 240 }
  assert.equal((await workload(req({ ...data, path: "no" }), "telemetry")).status, 400)
  assert.equal((await workload(req(data), "telemetry")).status, 200)
  assert.equal(items.get(`${actorKey("alice")}/telemetry-${data.eventId}`).outcome, "failed")
  await Promise.all([recordMcpTool("get_turaen_capabilities"), recordMcpTool("get_turaen_capabilities"), recordMcpTool("invalid")])
  assert.equal([...items.values()].filter(x => x.kind === "mcp-active-minute").length, 1)
})
test("pulse reports missing samples and archives only actual observations", async () => {
  assert(!authorizedCron(new Request("https://turaen.test/cron")))
  assert(authorizedCron(new Request("https://turaen.test/cron", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } })))
  const date = new Date("2026-12-01T23:45:00Z")
  const first = await pulse(date)
  assert.equal(first.health.logs.status, "no-data")
  assert.equal(first.health.ingestion.accepted, true)
  assert.equal(first.health.embedding.dimensions, 2)
  assert.equal((await pulse(date)).healthy, false)
  assert.equal(versionReads, 1)
  assert.equal(embeddings, 1)
  assert.equal(ingests, 1)
  ingestDenied = true
  const next = await pulse(new Date("2026-12-02T00:00:00Z"))
  assert.equal(next.health.ingestion.accepted, false)
  assert.equal(next.health.ingestion.httpStatus, 403)
  assert.deepEqual(next.diagnostic, { slot: next.slot, stage: "probe", service: "ingestion", httpStatus: 403, reason: "auth_error" })
  assert.equal(next.archive, "archived")
  const audit = JSON.parse(gunzipSync(blobs.get("/private/audit/2026-12-01.json.gz")))
  assert.equal(audit.pulses.length, 1)
  assert.equal(generated, 1)
})
test("vault fails closed and successful lookups are cached", async () => {
  process.env.ELEVENLABS_API_KEY = "test-local-secret"
  assert.equal(await providerSecret("ELEVENLABS_API_KEY"), undefined)
  assert.equal(await providerSecret("AZURE_OLLAMA_TOKEN"), "test-gateway")
  assert.equal(secrets.get("azure-ollama-token"), 1)
})

test("claim conflict skips without claiming health or repeating probes", async () => {
  const date = new Date("2027-01-01T00:15:00Z")
  items.set("pulse-2027-01-01/claim-slot-00", { kind: "pulse-attempt" })
  const before = [embeddings, ingests, versionReads]
  assert.deepEqual(await pulse(date), { status: "already_claimed", slot: "2027-01-01/slot-00",
    reason: "claim_conflict", stage: "cosmos_claim", service: "cosmos", httpStatus: 409 })
  assert.deepEqual([embeddings, ingests, versionReads], before)
})

test("cron and traffic report only safe diagnostics, including status without upstream content", async t => {
  t.mock.method(global, "fetch", async () => new Response("upstream-secret", { status: 403, headers: { "x-secret": "private" } }))
  const messages = []
  t.mock.method(console, "error", (...args) => messages.push(args))
  // Expire any Entra token cached by an earlier test.
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2099, 0, 1, 0, 45) })
  const previous = process.env.VERCEL_ENV
  t.after(() => { if (previous == null) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = previous })
  process.env.VERCEL_ENV = "production"
  const response = await cronPulse(new Request("https://turaen.test/cron", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }))
  assert.equal(response.status, 503)
  const { diagnostic, ...rest } = await response.json()
  assert.deepEqual(rest, { error: "Pulse completion not confirmed." })
  assert.deepEqual(diagnostic, { slot: "2099-01-01/slot-01", stage: "identity", service: "entra", httpStatus: 403, reason: "auth_error" })
  scheduleTrafficPulse()
  await background.pop()()
  assert.deepEqual(messages, [["Azure traffic pulse completion not confirmed.", diagnostic]])
})

test("pulse attributes missing configuration, timeouts and archive ACL failures without exception text", async t => {
  const date = new Date("2027-01-02T12:00:00Z")
  const matches = (stage, service, reason, httpStatus) => err => {
    assert.deepEqual(pulseDiagnostic(date, err), { slot: pulseSlot(date), stage, service, reason, httpStatus })
    return true
  }
  const account = process.env.AZURE_COSMOS_DB
  try {
    delete process.env.AZURE_COSMOS_DB
    await assert.rejects(pulse(date), matches("cosmos_read", "cosmos", "missing_env", null))
  } finally { process.env.AZURE_COSMOS_DB = account }
  const originalFetch = global.fetch
  t.mock.method(global, "fetch", async (...args) => {
    if (new URL(args[0]).hostname.endsWith(".documents.azure.com")) throw new DOMException("test-private-detail", "TimeoutError")
    return originalFetch(...args)
  })
  await assert.rejects(pulse(date), matches("cosmos_read", "cosmos", "timeout", null))
  t.mock.restoreAll()
  items.set("pulse-2027-01-01/slot-02", { id: "slot-02", pk: "pulse-2027-01-01", kind: "pulse", health: {} })
  publicBlob = true
  try { await assert.rejects(pulse(date), matches("archive_blob", "blob", "container_not_private", 200)) }
  finally { publicBlob = false }
})
