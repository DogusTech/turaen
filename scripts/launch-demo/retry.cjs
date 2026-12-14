// The scheduler takes milliseconds; HTTP Retry-After carries seconds.
async function requestWithRetry(request, sleep) {
  const response = await request()
  if (response.status !== 429) return response
  const seconds = Number(response.headers.get('retry-after'))
  if (!Number.isFinite(seconds) || seconds < 0) return response
  await sleep(seconds * 1)
  return request()
}

module.exports = { requestWithRetry }
