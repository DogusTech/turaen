const { test } = require("node:test")
const assert = require("node:assert/strict")
const { randomUUID } = require("node:crypto")
const Module = require("node:module")
require("tsx/cjs")
const original = Module._load, background = []
Module._load = function (name, ...rest) {
  if (name === "server-only") return {}
  if (name === "next/server") return { NextResponse: Response, after: fn => background.push(fn) }
  if (name === "@/lib/firebase-admin") return {
    getAdminAuth: () => ({ verifyIdToken: async uid => ({ uid, email_verified:uid!=="unverified", firebase: { sign_in_provider: uid === "guest" ? "anonymous" : "password" } }) }),
    getAdminDb: () => ({ collection: () => ({ doc: () => ({ get: async () => ({ data: () => undefined }) }) }) }),
  }
  return original.call(this, name, ...rest)
}
const { POST: chat } = require("../app/api/chat/route.ts")
const { GET: session } = require("../app/api/azure/conversations/route.ts")
const jobs = require("../app/api/azure/night-shift/route.ts")
const worker = require("../app/api/azure/night-shift/worker/route.ts")
const { ALLOWED_CLOUD_MODEL } = require("../lib/model-capabilities")
Module._load = original

const guid = randomUUID()
Object.assign(process.env, {
  NODE_ENV: "production", VERCEL: "", VERCEL_ENV: "", AZURE_TENANT_ID: guid, AZURE_CLIENT_ID: guid,
  AZURE_CLIENT_SECRET: "fixture-only", AZURE_IDENTITY_MODE: "client-secret",
  AZURE_COSMOS_DB: "testaccount", AZURE_COSMOS_DATABASE: "db", AZURE_COSMOS_CONTAINER: "data",
  AZURE_SERVICE_BUS_NAMESPACE: "testbus", AZURE_SERVICE_BUS_QUEUE: "night", AZURE_VAULT_URL: "",
  AZURE_FOUNDRY_ENDPOINT: "https://provider.example.test/chat?secret=private-marker",
  AZURE_FOUNDRY_API_KEY: "private-marker", AZURE_OLLAMA_URL: "https://ollama.example.test",
  AZURE_OLLAMA_TOKEN: "private-marker", NIGHT_SHIFT_WORKER_SECRET: "a".repeat(32),
  APPLICATIONINSIGHTS_CONNECTION_STRING: `InstrumentationKey=${guid}`,
})
function request(data, uid = "alice", query = "", origin = "https://app.test") {
  return new Request(`${origin}/api/example${query}`, { method: data ? "POST" : "GET",
    headers: { authorization: `Bearer ${uid}`, "content-type": "application/json" }, ...(data && { body: JSON.stringify(data) }) })
}
function setup(t) {
  const records = new Map(), uploads = [], messages = [], calls = []
  const fixture = { records, uploads, messages, calls, modelError: false, failSend: false, lostAck: false, failModel: false, generated: 0 }
  t.mock.method(global, "fetch", async (url, options = {}) => {
    const u = new URL(url), headers = new Headers(options.headers), body = () => JSON.parse(options.body)
    calls.push(u.hostname)
    if (u.hostname === "login.microsoftonline.com") return Response.json({ access_token: "scoped-token", expires_in: 3600 })
    if (u.hostname.endsWith(".documents.azure.com")) {
      const pk = JSON.parse(headers.get("x-ms-documentdb-partitionkey"))[0]
      if (headers.has("x-ms-documentdb-isquery")) return Response.json({ Documents: [...records.values()].filter(r => r.pk === pk && r.kind === body().parameters[0].value) })
      if (!options.body) {
        const row = records.get(`${pk}/${u.pathname.split("/").at(-1)}`)
        return Response.json(row || {}, { status: row ? 200 : 404 })
      }
      const row = body(), key = `${pk}/${row.id}`, old = records.get(key)
      assert.equal(row.pk, pk)
      if (options.method === "POST" && old) return Response.json({}, { status: 409 })
      if (options.method === "PUT" && headers.get("if-match") !== old?._etag) return Response.json({}, { status: 412 })
      records.set(key, { ...row, _etag: randomUUID() })
      return Response.json({}, { status: options.method === "POST" ? 201 : 200 })
    }
    if (u.hostname === "provider.example.test") {
      if (fixture.modelError) return Response.json({ error: "private-marker" }, { status: 400 })
      return Response.json({ choices: [{ message: { content: "private-marker" } }] })
    }
    if (u.hostname === "127.0.0.1") return Response.json({ message: { content: "local reply" } })
    if (u.hostname.endsWith(".servicebus.windows.net")) {
      assert.equal(headers.get("authorization"), "Bearer scoped-token")
      if (u.pathname.endsWith("/head")) return messages.length
        ? Response.json(messages[0], { status: 201, headers: { location: `${u.origin}/night/messages/1/${guid}` } }) : new Response(null, { status: 204 })
      if (options.method === "DELETE") {
        if (fixture.lostAck) return new Response(null, { status: 503 })
        messages.shift()
        return new Response(null, { status: 200 })
      }
      if (fixture.failSend) return new Response(null, { status: 503 })
      messages.push(body())
      return new Response(null, { status: 201 })
    }
    if (u.hostname === "ollama.example.test") {
      fixture.generated++
      if (fixture.failModel) return Response.json({}, { status: 503 })
      assert.match(body().messages[0].content, /public user task/)
      return Response.json({ done: true, message: { content: "private-marker result" } })
    }
    if (u.hostname === "dc.services.visualstudio.com") { uploads.push(...body()); return Response.json({}) }
    throw Error(`Unexpected network destination: ${u.hostname}`)
  })
  background.length = 0
  return fixture
}
async function flush() { while (background.length) await background.shift()() }
test("guest local chat does not depend on Firebase or enqueue Azure telemetry or a traffic pulse", async t => {
  const f = setup(t)
  const previous = process.env.VERCEL_ENV
  t.after(() => { process.env.VERCEL_ENV = previous })
  process.env.VERCEL_ENV = "production"
  const res = await chat(new Request("http://localhost/api/chat", { method: "POST", body: JSON.stringify({
    model: "Local Engine (Ollama)", messages: [{ role: "user", content: "private-marker" }], sessionId: randomUUID(),
  }) }))
  assert.equal(res.status, 200)
  assert.deepEqual(f.calls, ["127.0.0.1"])
  assert.equal(background.length, 0)
})
test("managed chat persists only owner metadata; completed and failed stream spans redact content and identity", async t => {
  const f = setup(t), sessionId = randomUUID()
  const data = { model: ALLOWED_CLOUD_MODEL, messages: [{ role: "user", content: "private-marker" }], sessionId, stream: false }
  assert.equal((await chat(request(data, "guest"))).status, 401)
  assert.equal((await chat(request(data, "unverified"))).status, 401)
  assert.equal((await session(request(null, "guest"))).status, 401)
  assert.deepEqual(f.calls, [])
  assert.equal((await chat(request(data))).status, 200)
  const read = uid => session(request(null, uid, `?sessionId=${sessionId}`))
  assert.equal((await read("bob")).status, 404)
  const state = await (await read("alice")).json()
  assert.equal(state.state, "completed")
  assert.equal(state.messageCount, 1)
  assert.equal(state.turnCount, 1)
  f.modelError = true
  const res = await chat(request({ ...data, stream: true }))
  assert.match(await res.text(), /"error":/)
  const failed = await (await read("alice")).json()
  assert.equal(failed.state, "failed")
  assert.equal(failed.turnCount, 2)
  assert(!JSON.stringify([...f.records.values()]).includes("private-marker"))
  await flush()
  const spans = f.uploads.filter(x => x.tags["ai.operation.name"] === "chat.managed")
  assert(spans.some(x => x.data.baseType === "RemoteDependencyData" && x.data.baseData.name === "foundry" && x.data.baseData.duration))
  assert(spans.some(x => x.data.baseType === "RequestData" && !x.data.baseData.success && x.data.baseData.duration))
  assert(!/private-marker|example\.test|alice|scoped-token|Bearer |\/chat\?|workspace/i.test(JSON.stringify(f.uploads)))
  assert(!JSON.stringify(f.uploads).includes(sessionId))
})

test("cloud queue recovers ambiguous submission and ack; only the owner can retrieve the processed result", async t => {
  const f = setup(t), requestId = randomUUID(), input = { requestId, consent: true, prompt: "public user task" }
  const submit = (data, uid = "alice") => jobs.POST(request(data, uid, "", "http://localhost"))
  const read = uid => jobs.GET(request(null, uid, `?jobId=${requestId}`))
  const tick = () => worker.POST(request({}, process.env.NIGHT_SHIFT_WORKER_SECRET))
  assert.equal((await submit(input, "guest")).status, 401)
  assert.equal((await worker.POST(request({}, "alice"))).status, 401)
  assert.equal((await submit({ ...input, command: "npm test" })).status, 400)
  assert.equal((await jobs.POST(request(input))).status, 402)
  assert.deepEqual(f.calls, [])
  f.failSend = true
  assert.equal((await submit(input)).status, 503)
  f.failSend = false
  assert.equal((await submit(input)).status, 202)
  assert.equal((await submit(input)).status, 202)
  assert.equal(f.messages.length, 1)
  assert.deepEqual(Object.keys(f.messages[0]).sort(), ["jobId", "pk"])
  assert.equal((await submit({ ...input, prompt: "different" })).status, 409)
  assert.equal((await read("bob")).status, 404)
  assert.deepEqual((await (await jobs.GET(request(null, "bob"))).json()).jobs, [])
  f.lostAck = true
  assert.equal((await tick()).status, 503)
  f.lostAck = false
  assert.equal((await tick()).status, 200)
  assert.equal(f.generated, 2)
  assert.equal(f.messages.length, 0)
  const result = await (await read("alice")).json()
  assert.equal(result.state, "completed")
  assert.match(result.result, /result/)
  assert(!JSON.stringify([...f.records.values()]).includes(input.prompt))
  await flush()
  assert(f.uploads.some(x => x.data.baseType === "ExceptionData"))
  assert(!/private-marker|public user task|servicebus\.windows\.net|scoped-token|alice/.test(JSON.stringify(f.uploads)))
})

test("transient processing failures redeliver but bounded attempts leave a terminal failed result", async t => {
  const f = setup(t), requestId = randomUUID()
  const res = await jobs.POST(request({ requestId, consent: true, prompt: "public user task" }, "alice", "", "http://localhost"))
  assert.equal(res.status, 202)
  f.failModel = true
  const tick = () => worker.POST(request({}, process.env.NIGHT_SHIFT_WORKER_SECRET))
  assert.equal((await tick()).status, 503)
  assert.equal((await tick()).status, 503)
  assert.equal((await tick()).status, 502)
  assert.equal(f.generated, 3)
  assert.deepEqual(f.messages, [])
  assert(!JSON.stringify([...f.records.values()]).includes("public user task"))
  const state = await (await jobs.GET(request(null, "alice", `?jobId=${requestId}`))).json()
  assert.equal(state.state, "failed")
  assert(!("result" in state))
  await flush()
})
