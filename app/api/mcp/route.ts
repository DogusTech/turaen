import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { createTools } from '@/packages/turaen-mcp/src/tools'
import { recordMcpTool } from '@/lib/server/azure/mcp'
import { scheduleTrafficPulse } from '@/lib/server/azure/traffic-pulse'
import { after } from 'next/server'
import { allowedHost, allowedOrigin, corsHeaders } from '@/packages/turaen-mcp/src/http-policy'
import { requestWindow } from '@/lib/server/request-window'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const admit = requestWindow(120)
let activeStreams = 0
function reject(status: number, message: string, extra: Record<string, string> = {}) {
  return Response.json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }, {
    status, headers: { ...corsHeaders, ...extra },
  })
}

async function handle(request: Request) {
  if (!allowedHost(request.headers.get('host'), process.env.VERCEL_URL)) return reject(403, 'Unexpected Host')
  if (!allowedOrigin(request.headers.get('origin'))) return reject(403, 'Unexpected Origin')

  const retry = admit(request)
  if (retry) return reject(429, 'Too many requests. Retry after the indicated interval.', { 'Retry-After': String(retry) })
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.headers.has('mcp-session-id')) return reject(404, 'Unknown session; initialize without a session ID')

  const get = request.method === 'GET'
  if (get && activeStreams >= 64) return reject(429, 'Stream capacity reached. Close unused streams and retry.', { 'Retry-After': '20' })
  const server = createTools(process.env.AZURE_MCP_TELEMETRY === 'true' ? tool => after(() => recordMcpTool(tool)) : undefined)
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: 65536, keepAliveMs: 5000,
  })
  if (get) activeStreams++
  let streaming = false
  try {
    await server.connect(transport)
    const response = await transport.handleRequest(request)
    if (request.method === 'POST' && response.ok) scheduleTrafficPulse()
    for (const [key, value] of Object.entries(corsHeaders)) response.headers.set(key, value)
    if (get && response.ok && response.body) {
      // No replay or cross-request notifications. Bound SSE lifetime and release
      // resources both on disconnect and before Vercel's function timeout.
      let closed = false
      const close = () => {
        if (closed) return
        closed = true
        activeStreams--
        clearTimeout(timer)
        request.signal.removeEventListener('abort', close)
        void server.close().catch(() => console.error('MCP stream cleanup failed'))
      }
      const timer = setTimeout(close, 20_000)
      request.signal.addEventListener('abort', close, { once: true })
      if (request.signal.aborted) close()
      streaming = true
      const channel = new TransformStream<Uint8Array, Uint8Array>()
      void response.body.pipeTo(channel.writable).then(close, close)
      return new Response(channel.readable, { status: response.status, headers: response.headers })
    }
    return response
  } finally {
    if (!streaming) {
      if (get) activeStreams--
      await server.close()
    }
  }
}

export { handle as POST, handle as GET, handle as DELETE, handle as OPTIONS }
