import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:3000/mcp')
const client = new Client({ name: 'turaen-route-smoke', version: '1' })
const transport = new StreamableHTTPClientTransport(url)
try {
  await client.connect(transport)
  assert.equal(transport.sessionId, undefined)
  const { tools } = await client.listTools()
  const examples = {
    plan_verification_loop: { description: 'Retry delay is too short' },
    assess_local_model_fit: { task: 'Repair the retry handler', files: 2 },
    get_turaen_capabilities: {},
  }
  assert.deepEqual(tools.map(t => t.name).sort(), Object.keys(examples).sort())
  for (const [name, args] of Object.entries(examples)) {
    const result = await client.callTool({ name, arguments: args })
    assert.ok(!result.isError && result.structuredContent, name)
  }
} finally { await client.close() }

const abort = new AbortController()
try {
  const get = await fetch(url, { headers: { Accept: 'text/event-stream' }, signal: AbortSignal.any([abort.signal, AbortSignal.timeout(12000)]) })
  assert.equal(get.status, 200)
  assert.match(get.headers.get('content-type'), /^text\/event-stream/)
} finally { abort.abort() }
assert.equal((await fetch(url, { method: 'DELETE' })).status, 200)
const options = await fetch(url, { method: 'OPTIONS', headers: { origin: 'http://localhost:6274' } })
assert.equal(options.status, 204)
assert.equal(options.headers.get('access-control-allow-origin'), '*')
console.log(`Verified stateless handshake, three tool calls, SSE, DELETE and preflight at ${url}`)
