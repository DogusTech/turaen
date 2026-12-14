/**
 * Server-side GPU billing ledger store.
 *
 * Holds the per-account `GpuBillingLedger` used by `/api/gpu/chat` and
 * `/api/gpu/invoice/*`. The map is module-scoped so all GPU routes in the same
 * server instance share one ledger.
 *
 * Production note: a durable store (Firestore / Stripe Invoicing) is the real
 * source of truth. This in-memory map keeps the routes correct and testable
 * without one; swapping it for Firestore only requires replacing
 * `readLedger` / `writeLedger`.
 */

import { type GpuBillingLedger, type GpuBillingSnapshot, createLedger, billingSnapshot } from "@/lib/gpu-billing"
import { PRO_PLAN_GPU_SECONDS, type GpuMeterInput } from "@/lib/gpu-metering"

const ledgers = new Map<string, GpuBillingLedger>()

/** Identifies the billed account for a request. */
export function gpuAccountKey(request: Request): string {
  const host = new URL(request.url).hostname || "unknown-host"
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || ""
  return `${host}::${forwarded || "local"}`
}

/** Reads (or lazily creates) the ledger for a request's account. */
export function readLedger(request: Request): GpuBillingLedger {
  const key = gpuAccountKey(request)
  const existing = ledgers.get(key)
  if (existing) return existing
  const fresh = createLedger()
  ledgers.set(key, fresh)
  return fresh
}

/** Persists the ledger for a request's account. */
export function writeLedger(request: Request, ledger: GpuBillingLedger): void {
  ledgers.set(gpuAccountKey(request), ledger)
}

/** Builds the quota/credit meter input for a request's entitlement + ledger. */
export function gpuMeterInput(
  tier: string,
  unlimited: boolean,
  ledger: GpuBillingLedger,
): GpuMeterInput {
  return {
    tier: tier === "pro" ? "pro" : "free",
    unlimited,
    usedGpuSeconds: ledger.usedGpuSeconds,
    quotaGpuSeconds: PRO_PLAN_GPU_SECONDS,
    creditsUsd: ledger.creditsUsd,
  }
}

/** Convenience snapshot used by the GET endpoints. */
export function gpuBillingState(
  tier: string,
  unlimited: boolean,
  ledger: GpuBillingLedger,
  now: number = Date.now(),
): GpuBillingSnapshot {
  return billingSnapshot(ledger, gpuMeterInput(tier, unlimited, ledger), now)
}