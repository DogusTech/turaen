import { createService } from './service.mjs'

const port = Number(process.env.PORT ?? 3001)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT')
const service = createService({ trustedProxies: process.env.TRUSTED_PROXIES })
const server = service.app.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Turaen MCP listening on port ${port}`))
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
function shutdown() {
  server.close()
  void service.close().catch(() => { console.error('Shutdown failed'); process.exitCode = 1 })
  setTimeout(() => server.closeAllConnections(), 5000).unref()
}
