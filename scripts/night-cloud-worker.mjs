// Run on a trusted worker host, separate from Electron and the browser.
import { setTimeout as delay } from "node:timers/promises"

const origin = new URL(process.env.NIGHT_SHIFT_APP_ORIGIN || "")
const secret = process.env.NIGHT_SHIFT_WORKER_SECRET || ""
if ((origin.protocol !== "https:" && !(origin.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname))) ||
  origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash || secret.length < 32)
  throw new Error("Configure a trusted application origin and dedicated worker secret.")
let stopping = false
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { stopping = true })
while (!stopping) {
  let pause = 15000
  try {
    const res = await fetch(new URL("/api/azure/night-shift/worker", origin), {
      method: "POST", headers: { authorization: `Bearer ${secret}` }, redirect: "error", signal: AbortSignal.timeout(125000),
    })
    if ([401, 403].includes(res.status)) throw new Error("Worker authorization rejected.")
    if (!res.ok) console.warn(`Night Shift worker tick returned ${res.status}.`)
    else if ((await res.json()).processed) pause = 0
  } catch (err) {
    if (err instanceof Error && err.message === "Worker authorization rejected.") { console.error(err.message); process.exitCode = 1; break }
    console.warn("Night Shift worker tick not confirmed.")
  }
  if (!stopping && pause) await delay(pause)
}
