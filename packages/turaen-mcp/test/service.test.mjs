import assert from 'node:assert/strict'
import { once } from 'node:events'
import { get } from 'node:http'
import test from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createService } from '../dist/service.mjs'

async function listen(t, options) {
  const service = createService(options)
  const http = service.app.listen(0, '127.0.0.1')
  await once(http, 'listening')
  t.after(async () => {
    await service.close()
    const closed = once(http, 'close')
    http.close()
    http.closeAllConnections()
    await closed
  })
  return new URL(`http://127.0.0.1:${http.address().port}/mcp`)
}

test('official client discovers, validates, calls and terminates', async t => {
  const url = await listen(t)
  const transport = new StreamableHTTPClientTransport(url)
  const client = new Client({ name: 'integration', version: '1' })
  try {
    await client.connect(transport)
    const id = transport.sessionId
    assert.ok(id)
    const { tools } = await client.listTools()
    assert.deepEqual(tools.map(tool => tool.name).sort(), ['assess_local_model_fit', 'get_turaen_capabilities', 'plan_verification_loop'])
    const call = async (name, args) => {
      const response = await client.callTool({ name, arguments: args })
      assert.ok(!response.isError, JSON.stringify(response.content))
      assert.deepEqual(response.structuredContent, JSON.parse(response.content[0].text))
      return response.structuredContent
    }
    const plan = await call('plan_verification_loop', { snippet: 'retryAfter(seconds)' })
    assert.equal(plan.scenario, 'retry')
    assert.deepEqual(await call('plan_verification_loop', { snippet: 'retryAfter(seconds)' }), plan)
    const invalid = await client.callTool({ name: 'plan_verification_loop', arguments: {} })
    assert.equal(invalid.isError, true)
    assert.equal((await call('assess_local_model_fit', { task: 'Rename a variable' })).recommendation, 'local-3b')
    assert.equal((await call('assess_local_model_fit', { task: 'Fix an async retry' })).recommendation, 'local-7b-to-8b')
    for (const localOnly of [true, false]) {
      const fit = await call('assess_local_model_fit', { task: 'Review file', inputTokens: 8000, contextWindow: 8192, localOnly })
      assert.equal(fit.recommendation, localOnly ? 'split-local-task' : 'cloud-or-night-shift')
    }
    assert.equal((await call('get_turaen_capabilities', {})).installation.storeId, '9P9SFWQGBSK7')
    await transport.terminateSession()
    assert.equal((await fetch(url, { method: 'DELETE', headers: { 'mcp-session-id': id } })).status, 404)
  } finally { await client.close() }
})

test('browser preflight, negotiated SSE GET and explicit session deletion', async t => {
  const url = await listen(t)
  const preflight = await fetch(url, { method: 'OPTIONS', headers: { origin: 'http://localhost:6274' } })
  assert.equal(preflight.status, 204)
  assert.match(preflight.headers.get('access-control-allow-headers'), /MCP-Session-Id/i)
  const response = await fetch(url, { method: 'POST',
    headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } } }),
  })
  await response.text()
  const headers = { 'mcp-session-id': response.headers.get('mcp-session-id'), accept: 'text/event-stream' }
  const abort = new AbortController()
  try {
    const stream = await fetch(url, { headers, signal: abort.signal })
    assert.equal(stream.status, 200)
    assert.match(stream.headers.get('content-type'), /text\/event-stream/)
  } finally { abort.abort() }
  assert.equal((await fetch(url, { method: 'DELETE', headers })).status, 200)
})

test('only the named production domains reach MCP session validation', async t => {
  const url = await listen(t)
  for (const [host, expected] of [['turaen.com', 400], ['WWW.TURAEN.COM:443', 400], ['mcp.turaen.com', 400], ['other.turaen.com', 403], ['turaen.com.example.org', 403]]) {
    const status = await new Promise((resolve, reject) => {
      get(url, { headers: { host } }, res => { res.resume(); resolve(res.statusCode) }).on('error', reject)
    })
    assert.equal(status, expected, host)
  }
})

test('bounded bodies, missing session, host/origin policy and per-IP throttling', async t => {
  const url = await listen(t, { limit: 2 })
  const unexpectedHost = await new Promise((resolve, reject) => {
    get(url, { headers: { host: 'other.invalid' } }, res => {
      res.resume()
      resolve(res.statusCode)
    }).on('error', reject)
  })
  assert.equal(unexpectedHost, 403)
  assert.equal((await fetch(url, { headers: { origin: 'null' } })).status, 403)
  assert.equal((await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify('x'.repeat(65536)) })).status, 413)
  assert.equal((await fetch(url)).status, 400)
  const throttled = await fetch(url)
  assert.equal(throttled.status, 429)
  assert.ok(throttled.headers.get('retry-after'))
})
