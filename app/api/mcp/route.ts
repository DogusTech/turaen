import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { createTools } from '@/packages/turaen-mcp/src/tools'
import { recordMcpTool } from '@/lib/server/azure/mcp'
import { scheduleTrafficPulse } from '@/lib/server/azure/traffic-pulse'
import { after } from 'next/server'
import { allowedHost, allowedOrigin, corsHeaders } from '@/packages/turaen-mcp/src/http-policy'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

// Per-instance backstop. A Vercel Firewall rule enforces the deployment-wide limit.
const counts = new Map<string, number>()
let resetAt = 0
function reject(status: number, message: string, extra: Record<string, string> = {}) {
  return Response.json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }, {
    status, headers: { ...corsHeaders, ...extra },
  })
}

async function handle(request: Request) {
  if (!allowedHost(request.headers.get('host'), process.env.VERCEL_URL)) return reject(403, 'Unexpected Host')
  if (!allowedOrigin(request.headers.get('origin'))) return reject(403, 'Unexpected Origin')

  const now = Date.now()
  if (now >= resetAt) { counts.clear(); resetAt = now + 60_000 }
  const ip = (process.env.VERCEL === '1' && request.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim()) || 'local'
  const count = counts.get(ip) ?? 0
  if (count >= 120 || (!count && counts.size >= 8192)) {
    return reject(429, 'Too many requests', { 'Retry-After': String(Math.ceil((resetAt - now) / 1000)) })
  }
  counts.set(ip, count + 1)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.headers.has('mcp-session-id')) return reject(404, 'Unknown session; initialize without a session ID')

  const server = createTools(process.env.AZURE_MCP_TELEMETRY === 'true' ? tool => after(() => recordMcpTool(tool)) : undefined)
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: 65536, keepAliveMs: 5000,
  })
  await server.connect(transport)
  let streaming = false
  try {
    const response = await transport.handleRequest(request)
    if (request.method === 'POST' && response.ok) scheduleTrafficPulse()
    for (const [key, value] of Object.entries(corsHeaders)) response.headers.set(key, value)
    if (request.method === 'GET' && response.ok) {
      // No replay or cross-request notifications. Bound SSE lifetime and release
      // resources both on disconnect and before Vercel's function timeout.
      const close = () => {
        clearTimeout(timer)
        request.signal.removeEventListener('abort', close)
        void server.close().catch(() => console.error('MCP stream cleanup failed'))
      }
      const timer = setTimeout(close, 20_000)
      request.signal.addEventListener('abort', close, { once: true })
      if (request.signal.aborted) close()
      streaming = true
    }
    return response
  } finally {
    if (!streaming) await server.close()
  }
}

export { handle as POST, handle as GET, handle as DELETE, handle as OPTIONS }
