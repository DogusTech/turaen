const { test } = require("node:test")
const assert = require("node:assert/strict")
require("tsx/cjs")
const { requestResponsesChat } = require("../lib/azure-openai-responses")
const { requestFoundryChat } = require("../lib/azure-foundry")
const { fetchWithRetry } = require("../lib/network-resilience")
const { requestWindow } = require("../lib/server/request-window")
const { sanitizeToolMessageOrder } = require("../lib/tool-message-sanitizer")
const env = { AZURE_FOUNDRY_API_KEY: "fixture-only", AZURE_OPENAI_RESPONSES_ENDPOINT: "https://fixture.openai.azure.com/openai/v1" }
const responses = opts => requestResponsesChat({ env, input: [{ role: "user", content: "hello" }], ...opts })
const foundry = opts => requestFoundryChat({ env, messages: [{ role: "user", content: "hello" }], ...opts })

test("Responses handles fragmented UTF-8, CRLF, and an unterminated final event", async t => {
  const data = Buffer.from('event: delta\r\ndata: {"type":"response.output_text.delta","delta":"🌱"}\r\n\r\ndata: {"type":"response.completed"}')
  t.mock.method(global, "fetch", async () => new Response(new ReadableStream({
    start(c) { for (const byte of data) c.enqueue(Uint8Array.of(byte)); c.close() },
  })))
  const tokens = []
  const result = await responses({ stream: true, onToken: t => tokens.push(t) })
  assert.equal(result.ok, true)
  assert.deepEqual(tokens, ["🌱"])
})

test("truncated, incomplete or malformed streams never authorize partial output/tool calls", async t => {
  const frames = [
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"read","arguments":"{"}}]}}]}\n\n',
    'data: {"type":"response.output_text.delta","delta":"partial"}\n\ndata: {"type":"response.incomplete","error":{"message":"private-marker"}}\n\n',
    'data: not-json\n\n',
  ]
  t.mock.method(global, "fetch", async () => new Response(frames.shift()))
  for (const send of [foundry, responses, foundry]) {
    const result = await send({stream:true})
    assert.equal(result.ok, false)
    assert.equal(result.status, 502)
    assert(!result.toolCalls)
    assert(!result.error.includes("private-marker"))
  }
})

test("Responses retries an explicitly unsupported reasoning parameter only, without leaking upstream errors", async t => {
  let error = { message: "invalid private-marker input" }
  const bodies = []
  t.mock.method(global, "fetch", async (url, opts) => {
    assert.equal(url, env.AZURE_OPENAI_RESPONSES_ENDPOINT + "/responses")
    assert.equal(opts.redirect, "error")
    const body = JSON.parse(opts.body)
    bodies.push(body)
    return body.reasoning ? Response.json({error}, {status:400}) : Response.json({output_text:"ok"})
  })
  const denied = await responses({reasoningEffort:"high"})
  assert.equal(denied.status, 400)
  assert(!denied.error.includes("private-marker"))
  assert.equal(bodies.length, 1)
  error = { param: "reasoning.effort", message: "not supported" }
  assert.equal((await responses({reasoningEffort:"high"})).content, "ok")
  assert.equal(bodies.length, 3)
  assert(!bodies[2].reasoning)
})

test("managed secrets stay on Azure and ambiguous POST failures are not replayed", async t => {
  const reset = Object.assign(new Error("connection reset"), { code: "ECONNRESET" })
  const fetch = t.mock.method(global, "fetch", async () => { throw reset })
  for (const endpoint of ["http://fixture.openai.azure.com", "https://elsewhere.test", "https://fixture.openai.azure.com/?token=fixture-only"]) {
    assert.equal((await responses({env:{...env, AZURE_OPENAI_RESPONSES_ENDPOINT:endpoint}})).ok, false)
  }
  assert.equal(fetch.mock.callCount(), 0)
  await assert.rejects(fetchWithRetry("https://fixture.openai.azure.com", {method:"POST"}), reset)
  assert.equal(fetch.mock.callCount(), 1)
})

test("parallel tool replies are preserved once each and unanswered tool calls are trimmed", () => {
  const group = [{role:"assistant",tool_calls:[{id:"a"},{id:"b"},{id:"c"}]},
    ...["a","b","a"].map(id => ({role:"tool",tool_call_id:id}))]
  const turns = sanitizeToolMessageOrder(group)
  assert.deepEqual(turns.map(t => t.tool_call_id), [undefined,"a","b"])
  assert.deepEqual(turns[0].tool_calls, [{id:"a"},{id:"b"}])
})

test("request windows ignore untrusted forwarding headers, then reopen at the deadline", t => {
  let now = 10000
  t.mock.method(Date, "now", () => now)
  const admit = requestWindow(1)
  const request = addr => new Request("https://app.example", {headers:{"x-forwarded-for":addr}})
  assert.equal(admit(request("first")), 0)
  assert.equal(admit(request("second")), 60)
  now += 60_000
  assert.equal(admit(request("first")), 0)
})

test("cancelling during retry backoff prevents a second provider dispatch", async t => {
  const controller = new AbortController()
  const fetch = t.mock.method(global, "fetch", async () => { throw Object.assign(new Error(), {code:"EAI_AGAIN"}) })
  await assert.rejects(fetchWithRetry("https://fixture.openai.azure.com", {method:"POST",signal:controller.signal,
    onRetry:() => controller.abort()}), {name:"AbortError"})
  assert.equal(fetch.mock.callCount(),1)
})
