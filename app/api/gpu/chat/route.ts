export const maxDuration = 300

import { NextResponse } from "next/server"
import { verifiedUid } from "@/lib/server/azure/auth"
import { resolveRequestEntitlement } from "@/lib/server/entitlement"
import {
  GPU_EFFECTIVE_RATE_PER_SECOND,
  GPU_ISOLATION,
  GPU_ISOLATION_SUMMARY,
  GPU_MODEL_LABEL,
  GPU_PRIVACY_BADGE,
  applyGpuCharge,
  computeGpuUsage,
  gpuUsagePercent,
  normalizeGpuProvenance,
  resolveGpuChatEndpoint,
  resolveGpuConfig,
  roundCurrency,
} from "@/lib/gpu-metering"
import { accrueUsage, formatUsd } from "@/lib/gpu-billing"
import { gpuBillingState, gpuMeterInput, readLedger, writeLedger } from "@/lib/server/gpu-ledger"
import { fetchWithRetry, describeFetchFailure, classifyFetchError } from "@/lib/network-resilience"

/** Active-execution timeout for the GPU call (cold start is not counted here). */
const GPU_REQUEST_TIMEOUT_MS = 180_000

/**
 * Extracts the upstream-reported active GPU seconds from a self-hosted GPU
 * response body. The endpoint is authoritative: it measures the real compute
 * window on the rented GPU, so we prefer it over the web-tier wall clock when
 * present and finite.
 */
function upstreamActiveSeconds(payload: Record<string, unknown>): number | null {
  const raw = payload.active_seconds
  const numeric = Number(raw)
  if (!Number.isFinite(numeric) || numeric <= 0) return null
  return roundCurrency(numeric)
}

export async function GET(request: Request) {
  const entitlement = resolveRequestEntitlement(request)
  const ledger = readLedger(request)
  const meter = gpuMeterInput(entitlement.tier, entitlement.unlimited, ledger)
  const usage = computeGpuUsage(meter)
  const billing = gpuBillingState(entitlement.tier, entitlement.unlimited, ledger)
  const config = resolveGpuConfig()
  return NextResponse.json(
    {
      // The self-hosted GPU path is only usable when the endpoint is explicitly
      // configured. We never advertise (or fall back to) a third-party endpoint.
      configured: config.configured,
      model: GPU_MODEL_LABEL,
      servedModel: config.modelId,
      gpu: config.gpuType,
      ratePerSecond: GPU_EFFECTIVE_RATE_PER_SECOND,
      tier: usage.tier,
      unlimited: usage.unlimited,
      allowed: config.configured && usage.allowed && !billing.locked,
      remainingQuota: usage.unlimited ? null : usage.remainingQuota,
      remainingCredits: usage.remainingCredits,
      usagePercent: gpuUsagePercent(meter),
      billing,
      invoices: ledger.invoices,
      draftAmountUsd: ledger.draftAmountUsd,
      draftActiveSeconds: ledger.draftActiveSeconds,
      // Privacy/isolation contract surfaced to the UI (no internal URL leaked).
      privacy: {
        badge: GPU_PRIVACY_BADGE,
        summary: GPU_ISOLATION_SUMMARY,
        isolation: GPU_ISOLATION,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  )
}

export async function POST(request: Request) {
  if (!await verifiedUid(request).catch(() => null)) return NextResponse.json({error:"Sign in to use hosted GPU models."}, {status:401})
  const entitlement = resolveRequestEntitlement(request)
  const config = resolveGpuConfig()

  let body: { messages?: unknown; model?: unknown; stream?: unknown; thinkingDepth?: unknown; max_tokens?: unknown } = {}
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 })
  }
  const messages = Array.isArray(body.messages) ? body.messages : []
  if (messages.length === 0) {
    return NextResponse.json({ error: "At least one message is required." }, { status: 400 })
  }
  // Thinking depth (None/Low/Medium/High) tunes the reasoning budget. The depth
  // instruction already travels inside the system message; max_tokens is passed
  // straight through to the endpoint so deeper budgets are honoured.
  const thinkingDepth = typeof body.thinkingDepth === "string" ? body.thinkingDepth : "none"
  const maxTokens = Number.isFinite(Number(body.max_tokens)) && Number(body.max_tokens) > 0
    ? Math.min(16384, Math.floor(Number(body.max_tokens)))
    : 2048

  // ---- Gate 0: self-hosted endpoint must be configured. ----
  // Never route a job to a third-party GPU: if the rented endpoint is unset we
  // refuse instead of silently leaking the prompt to an external service.
  if (!config.configured) {
    return NextResponse.json(
      {
        error:
          "Self-hosted Cloud GPU is not configured. Set MODAL_GPU_ENDPOINT_URL to your rented GPU " +
          "endpoint so prompts run on your own isolated GPU. Nothing was sent anywhere.",
        code: "GPU_NOT_CONFIGURED",
        configured: false,
        privacy: { badge: GPU_PRIVACY_BADGE, summary: GPU_ISOLATION_SUMMARY, isolation: GPU_ISOLATION },
      },
      { status: 503 },
    )
  }

  // ---- Gate 1: overdue invoice lock. Block BEFORE any GPU wake-up. ----
  const ledger = readLedger(request)
  const billing = gpuBillingState(entitlement.tier, entitlement.unlimited, ledger)
  if (billing.locked && billing.dueInvoice) {
    return NextResponse.json(
      {
        error:
          `Cloud GPU is paused: invoice ${billing.dueInvoice.invoiceId} for ${formatUsd(billing.dueInvoice.amountUsd)} ` +
          `is overdue (due ${billing.dueInvoice.dueDate}). Pay the invoice to re-enable ${GPU_MODEL_LABEL}.`,
        code: "BILLING_OVERDUE",
        invoiceId: billing.dueInvoice.invoiceId,
        amountDueUsd: billing.dueInvoice.amountUsd,
        dueDate: billing.dueInvoice.dueDate,
        billing,
      },
      { status: 402 },
    )
  }

  // ---- Gate 2: quota / credits. Never wake the GPU without an entitlement. ----
  const input = gpuMeterInput(entitlement.tier, entitlement.unlimited, ledger)
  const before = computeGpuUsage(input)
  if (!before.allowed) {
    return NextResponse.json(
      {
        error:
          "No Cloud GPU capacity available. Pro Plan GPU quota is exhausted and the Pay-As-You-Go balance is empty. " +
          "Upgrade to Pro or add Pay-As-You-Go credits to run " + GPU_MODEL_LABEL + ".",
        code: "GPU_QUOTA_EXHAUSTED",
        remainingQuota: before.remainingQuota,
        remainingCredits: before.remainingCredits,
        billing,
      },
      { status: before.denyStatus ?? 402 },
    )
  }

  const endpoint = resolveGpuChatEndpoint(config.endpoint)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), GPU_REQUEST_TIMEOUT_MS)

  // Active execution window only: the clock starts when the GPU accepts the call
  // and stops when the response settles, so cold-start wake time is not billed.
  let activeStartedAt = 0
  let succeeded = false

  try {
    const upstream = await fetchWithRetry(
      endpoint,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: config.modelId,
          messages,
          stream: false,
          max_tokens: maxTokens,
          turaen: { thinkingDepth },
        }),
        signal: controller.signal,
        retries: 2,
        baseDelayMs: 500,
      },
    )
    activeStartedAt = activeStartedAt || Date.now()

    if (!upstream.ok) {
      let detail = ""
      try { detail = (await upstream.text()).slice(0, 500) } catch { /* body unreadable */ }
      return NextResponse.json(
        {
          // Include the exact resolved URL so a 404 immediately shows which path
          // was called (e.g. a doubled `/v1/chat/completions` from a mis-set
          // MODAL_GPU_ENDPOINT_URL).
          error:
            `Self-hosted Cloud GPU returned HTTP ${upstream.status} at ${endpoint}. ` +
            `Verify MODAL_GPU_ENDPOINT_URL points at your Modal chat-completions route. ${detail}`.trim(),
          code: "GPU_UPSTREAM_ERROR",
          target: endpoint,
          activeSeconds: 0,
          billedAmount: 0,
          remainingQuota: before.remainingQuota,
          remainingCredits: before.remainingCredits,
          waking: false,
        },
        { status: 502 },
      )
    }

    const payload = (await upstream.json().catch(() => ({}))) as {
      reply?: string
      response?: string
      message?: { content?: string }
      choices?: Array<{ message?: { content?: string } }>
      active_seconds?: number
      served_model?: string
      gpu?: string
      isolation?: string
      persists_payloads?: boolean
      queue_seconds?: number
    }
    const reply = String(
      payload.reply
        ?? payload.response
        ?? payload.message?.content
        ?? payload.choices?.[0]?.message?.content
        ?? "",
    )

    // Prefer the endpoint's authoritative compute time; fall back to our clock.
    const clockSeconds = activeStartedAt ? roundCurrency(Math.max(0, (Date.now() - activeStartedAt) / 1000)) : 0
    const activeSeconds = upstreamActiveSeconds(payload as Record<string, unknown>) ?? clockSeconds
    succeeded = reply.length > 0

    // Only successful calls accrue: a failed/empty reply records nothing.
    const charge = applyGpuCharge({ ...input, activeSeconds, succeeded })
    const nextLedger = accrueUsage(ledger, { activeSeconds: charge.billedSeconds, succeeded })
    writeLedger(request, nextLedger)
    const nextBilling = gpuBillingState(entitlement.tier, entitlement.unlimited, nextLedger)
    const provenance = normalizeGpuProvenance(payload as Record<string, unknown>, config)

    return NextResponse.json(
      {
        reply,
        activeSeconds: succeeded ? charge.billedSeconds : 0,
        billedAmount: charge.billedAmount,
        remainingQuota: before.unlimited ? null : nextBilling.remainingQuota,
        remainingCredits: nextBilling.remainingCredits,
        usagePercent: nextBilling.usagePercent,
        billing: nextBilling,
        // What ran the job and where — the self-hosted/isolated GPU promise.
        provenance,
        privacy: {
          badge: GPU_PRIVACY_BADGE,
          summary: GPU_ISOLATION_SUMMARY,
          isolation: GPU_ISOLATION,
          persisted: provenance.persistsPayloads,
        },
        wallet: {
          remainingQuota: before.unlimited ? null : nextBilling.remainingQuota,
          remainingCredits: nextBilling.remainingCredits,
          usagePercent: nextBilling.usagePercent,
          activeSeconds: succeeded ? charge.billedSeconds : 0,
          billedAmount: charge.billedAmount,
          waking: false,
        },
        waking: false,
      },
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch (error) {
    // Timeout / network / TLS failure: never bill. Report actionable detail.
    const { aborted } = classifyFetchError(error, controller.signal)
    const detail = describeFetchFailure({ error, timeoutMs: GPU_REQUEST_TIMEOUT_MS })
    return NextResponse.json(
      {
        error: aborted
          ? `Self-hosted Cloud GPU request timed out after ${GPU_REQUEST_TIMEOUT_MS / 1000}s at ${endpoint}. Nothing was billed. Detail: ${detail}`
          : `Self-hosted Cloud GPU is unreachable at ${endpoint}. Nothing was billed. Detail: ${detail}`,
        code: aborted ? "GPU_TIMEOUT" : "GPU_NETWORK_ERROR",
        target: endpoint,
        activeSeconds: 0,
        billedAmount: 0,
        remainingQuota: before.unlimited ? null : before.remainingQuota,
        remainingCredits: before.remainingCredits,
        waking: false,
      },
      { status: 504 },
    )
  } finally {
    clearTimeout(timeout)
  }
}

/**
 * Scales the self-hosted GPU to zero immediately: no request is dispatched, no
 * compute window opens and nothing is billed. Used by the UI "Scale to zero now"
 * action so a user can guarantee the rented GPU (and its in-memory context) is
 * released the moment a job finishes, instead of waiting for the idle window.
 */
export async function DELETE(request: Request) {
  if (!await verifiedUid(request).catch(() => null)) return NextResponse.json({error:"Sign in to manage hosted GPU capacity."}, {status:401})
  const config = resolveGpuConfig()
  return NextResponse.json(
    {
      scaledToZero: true,
      configured: config.configured,
      // The container also self-terminates after its idle window; this simply
      // stops opening any further compute window from the web tier.
      message: config.configured
        ? `${GPU_MODEL_LABEL} is releasing its idle GPU. No further compute window was opened and nothing was billed.`
        : "No self-hosted GPU endpoint is configured, so there is nothing to release.",
      privacy: { badge: GPU_PRIVACY_BADGE, summary: GPU_ISOLATION_SUMMARY, isolation: GPU_ISOLATION },
    },
    { headers: { "Cache-Control": "no-store" } },
  )
}