import "server-only"
import { after } from "next/server"
import { pulse, pulseDiagnostic } from "./pulse"

let nextAttempt = 0

export function scheduleTrafficPulse() {
  const now = Date.now()
  if (process.env.VERCEL_ENV !== "production" || now < nextAttempt) return
  nextAttempt = now + 30 * 60_000
  after(async () => {
    const started = new Date()
    try {
      // All trigger sources share the same atomic Cosmos claim per UTC slot.
      const result = await pulse(started)
      if (result.status === "completed" && !result.healthy) console.warn("Azure traffic pulse degraded:", result.diagnostic)
    } catch (err) {
      console.error("Azure traffic pulse completion not confirmed.", pulseDiagnostic(started, err))
    }
  })
}
