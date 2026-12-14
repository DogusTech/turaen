import { randomUUID } from 'node:crypto'
import express, { type ErrorRequestHandler, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js'
import { createTools } from './tools.js'
import { allowedHost, allowedOrigin, corsHeaders } from './http-policy.js'

function reject(res: Response, status: number, message: string) {
  res.status(status).json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null })
}

export function createService({ trustedProxies = '', limit = 120 } = {}) {
  const app = express()
  app.disable('x-powered-by')
  if (trustedProxies) app.set('trust proxy', trustedProxies.split(',').map(value => value.trim()))
  const sessions = new Map<string, { transport: StreamableHTTPServerTransport; ip: string; touched: number }>()
  const expire = setInterval(() => {
    for (const [id, session] of sessions) if (Date.now() - session.touched >= 15 * 60_000) {
      sessions.delete(id)
      void session.transport.close().catch(() => console.error('MCP transport cleanup failed'))
    }
  }, 60_000).unref()

  app.get('/healthz', (_req, res) => { res.json({ status: 'ok' }) })
  app.use('/mcp', (req, res, next) => {
    if (!allowedHost(req.headers.host)) return reject(res, 403, 'Unexpected Host')
    const origin = req.get('origin')
    if (!allowedOrigin(origin)) return reject(res, 403, 'Unexpected Origin')
    res.set(corsHeaders)
    next()
  }, rateLimit({
    windowMs: 60_000, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, res) => reject(res, 429, 'Too many requests; retry after the indicated interval'),
  }))
  app.options('/mcp', (_req, res) => { res.sendStatus(204) })
  app.all('/mcp', express.json({ limit: '64kb', inflate: false }), async (req, res) => {
    if (!['POST', 'GET', 'DELETE'].includes(req.method)) {
      res.set('Allow', 'POST, GET, DELETE, OPTIONS')
      return reject(res, 405, 'Method not allowed')
    }
    const id = req.get('mcp-session-id')
    if (id !== undefined) {
      const session = sessions.get(id)
      if (!session) return reject(res, 404, 'Session expired or unknown; initialize again')
      session.touched = Date.now()
      await session.transport.handleRequest(req, res, req.body)
      return
    }
    if (req.method !== 'POST' || !isInitializeRequest(req.body)) return reject(res, 400, 'Initialize a session first')
    const ip = req.ip || req.socket.remoteAddress || 'unknown'
    if (sessions.size >= 512 || Array.from(sessions.values()).filter(s => s.ip === ip).length >= 12) {
      res.set('Retry-After', '60')
      return reject(res, 429, 'Session capacity reached; close unused sessions')
    }
    const key = randomUUID()
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => key, maxRequestBodySize: 65536 })
    sessions.set(key, { transport, ip, touched: Date.now() })
    transport.onclose = () => { sessions.delete(key) }
    try {
      await createTools().connect(transport)
      await transport.handleRequest(req, res, req.body)
    } finally {
      if (!transport.sessionId || res.statusCode >= 400) {
        sessions.delete(key)
        await transport.close()
      }
    }
  })
  const errors: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err)
    const status = err.status === 413 ? 413 : err.status === 415 ? 415 : err.status === 400 ? 400 : 500
    if (status === 500) console.error('MCP request failed')
    reject(res, status, status === 500 ? 'Internal error' : 'Invalid request body')
  }
  app.use(errors)
  return { app, async close() {
    clearInterval(expire)
    await Promise.all([...sessions.values()].map(s => s.transport.close()))
    sessions.clear()
  } }
}
