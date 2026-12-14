const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const net = require('node:net')
const { randomUUID } = require('node:crypto')

async function main() {
  const next = require.resolve('next/dist/bin/next')
  const electron = require('electron')
  const record = process.argv.includes('--record')
  const root = path.resolve(__dirname, '..', '..')
  const port = 3000
  // Never point the privileged desktop window at someone else's local server.
  const free = await new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.once('error', err => err.code === 'EADDRINUSE' ? resolve(false) : reject(err))
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)))
  })
  if (!free) {
    const nonce = randomUUID()
    const name = `trailer-probe-${nonce}.txt`
    const file = path.join(root, 'public', name)
    fs.writeFileSync(file, nonce, { flag: 'wx' })
    try {
      const r = await fetch(`http://127.0.0.1:${port}/${name}`, { redirect: 'error', signal: AbortSignal.timeout(10000) })
      if (!r.ok || await r.text() !== nonce) throw new Error('Port 3000 is not serving this checkout.')
    } finally { fs.unlinkSync(file) }
  }
  const scratch = record ? fs.mkdtempSync(path.join(os.tmpdir(), 'turaen-trailer-')) : null
  const workspace = scratch ? path.join(scratch, 'retry-handler') : fs.mkdtempSync(path.join(os.tmpdir(), 'turaen-retry-'))
  if (scratch) fs.mkdirSync(workspace)
  for (const name of ['retry.cjs', 'retry.spec.cjs']) {
    fs.copyFileSync(path.join(__dirname, name), path.join(workspace, name))
  }
  const url = `http://127.0.0.1:${port}/mac-test`
  const env = { ...process.env, TURAEN_DEMO_WORKSPACE: workspace, TURAEN_ELECTRON_URL: url }
  if (record) env.TURAEN_NODE_BINARY = process.execPath
  const web = free ? spawn(process.execPath, [next, 'dev', '--webpack', '-H', '127.0.0.1', '-p', String(port)], { cwd: root, env, stdio: 'inherit' }) : null
  let desktop
  const stop = () => { desktop?.kill(); web?.kill() }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  try {
    let ready = false
    for (let i = 0; i < 90 && (!web || web.exitCode === null); i++) {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) }).catch(() => null)
      if (res?.ok && (!web || web.exitCode === null)) { ready = true; break }
      if (res && !res.ok) throw new Error(`Demo page returned HTTP ${res.status}`)
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    if (!ready) throw new Error('Local demo server did not become ready.')
    console.log(`Demo workspace: ${workspace}`)
    desktop = spawn(electron, [`--user-data-dir=${workspace}-profile`, record ? path.join(__dirname, '../trailer/capture.cjs') : '.'], { cwd: root, env, stdio: 'inherit' })
    await new Promise((resolve, reject) => {
      desktop.once('error', reject)
      desktop.once('exit', code => code === 0 ? resolve() : reject(new Error(`Electron exited: ${code}`)))
    })
  } finally {
    stop()
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
