import "server-only"
import { after } from "next/server"
import { pulse } from "./pulse"

let nextAttempt = 0

export function scheduleTrafficPulse() {
  const now = Date.now()
  if (process.env.VERCEL_ENV !== "production" || now < nextAttempt) return
  nextAttempt = now + 30 * 60_000
  after(async () => {
    try {
      // All trigger sources share the same atomic Cosmos claim per UTC slot.
      const result = await pulse()
      if (!result.healthy) console.warn("Azure traffic pulse degraded:", result.slot)
    } catch {
      console.error("Azure traffic pulse completion not confirmed.")
    }
  })
}
