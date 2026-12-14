const { test } = require('node:test')
const assert = require('node:assert/strict')
const { requestWithRetry } = require('./retry.cjs')

test('a successful request is not retried', async () => {
  const ok = new Response(null, { status: 204 })
  assert.equal(await requestWithRetry(() => ok, () => assert.fail('unexpected delay')), ok)
})

test('rate limiting respects Retry-After before a second attempt', async () => {
  const responses = [
    new Response(null, { status: 429, headers: { 'retry-after': '3' } }),
    new Response(null, { status: 204 }),
  ]
  const waits = []
  const result = await requestWithRetry(() => responses.shift(), ms => waits.push(ms))
  assert.deepEqual(waits, [3000])
  assert.equal(result.status, 204)
})
