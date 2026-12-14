import { NextResponse } from "next/server"
import { resolveRequestEntitlement } from "@/lib/server/entitlement"
import {
  GPU_BASE_RATE_PER_SECOND,
  GPU_EFFECTIVE_RATE_PER_SECOND,
  GPU_ISOLATION,
  GPU_ISOLATION_SUMMARY,
  GPU_MODEL_LABEL,
  GPU_PRIVACY_BADGE,
  GPU_PROVIDER_KEY,
  PAYG_MARKUP,
  PRO_PLAN_GPU_SECONDS,
  resolveGpuConfig,
} from "@/lib/gpu-metering"
import { INVOICE_DUE_DAYS } from "@/lib/gpu-billing"

const NO_STORE = { "Cache-Control": "no-store" }

/**
 * Describes the self-hosted Cloud GPU capability: which model and GPU you rent,
 * the isolation/privacy contract, the metering rate and the invoice/payment-lock
 * policy. Read-only and cheap — it never wakes the GPU.
 *
 * When `MODAL_GPU_ENDPOINT_URL` is unset the capability is reported as
 * unavailable rather than silently pointing at a shared third-party endpoint.
 */
export async function GET(request: Request) {
  const entitlement = resolveRequestEntitlement(request)
  const config = resolveGpuConfig()
  return NextResponse.json(
    {
      provider: GPU_PROVIDER_KEY,
      label: GPU_MODEL_LABEL,
      available: config.configured,
      // Provenance of the rented GPU (never the internal endpoint URL itself).
      selfHosted: true,
      isolation: GPU_ISOLATION,
      privacy: {
        badge: GPU_PRIVACY_BADGE,
        summary: GPU_ISOLATION_SUMMARY,
        persistsPayloads: GPU_ISOLATION.persistsPayloads,
        logsPayloads: GPU_ISOLATION.logsPayloads,
        scaleToZero: GPU_ISOLATION.scaleToZero,
      },
      model: {
        servedModel: config.modelId,
        parametersBillion: 32,
        textOnly: true,
      },
      gpu: {
        type: config.gpuType,
        minVramGb: 32,
        onDemand: true,
      },
      metering: {
        baseRatePerSecond: GPU_BASE_RATE_PER_SECOND,
        markup: PAYG_MARKUP,
        effectiveRatePerSecond: GPU_EFFECTIVE_RATE_PER_SECOND,
        proPlanGpuSeconds: PRO_PLAN_GPU_SECONDS,
        billsActiveSecondsOnly: true,
        coldStartFree: true,
        failedRequestsFree: true,
      },
      billing: {
        invoiceDueDays: INVOICE_DUE_DAYS,
        payToUnlock: true,
      },
      entitlement: {
        tier: entitlement.tier,
        unlimited: entitlement.unlimited,
      },
    },
    { headers: NO_STORE },
  )
}