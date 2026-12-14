export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID, Authorization',
  'Access-Control-Expose-Headers': 'MCP-Session-Id, MCP-Protocol-Version, Retry-After, RateLimit, RateLimit-Policy',
  'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no',
}

export function allowedHost(host?: string | null, deploymentHost?: string) {
  if (!host) return false
  return /^(?:(?:(?:www|mcp)\.)?turaen\.com|localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)
    || host.toLowerCase() === deploymentHost?.toLowerCase()
}

export function allowedOrigin(origin?: string | null) {
  if (origin == null) return true
  const url = URL.canParse(origin) ? new URL(origin) : null
  return !!url && url.origin === origin && (url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
}
