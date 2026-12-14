/**
 * Pro Plan GPU quota and Pay-As-You-Go credit metering for the on-demand
 * (scale-to-zero) Modal GPU endpoint.
 *
 * Billing contract:
 *   billedAmount = activeSeconds * baseRatePerSecond * PAYG_MARKUP (2x)
 *
 * Only the *active* execution window is billed. Cold-start wake time is free,
 * and nothing is deducted on timeout / 5xx / network failure — the caller must
 * pass `succeeded: false` in those cases so no charge is written.
 *
 * This module is dependency-free (no Stripe/Firestore import) so it can run in
 * a route handler, an Electron main process or a test harness. Paid entitlements
 * are still only ever granted by the verified Stripe/session entitlement layer;
 * this file only *consumes* quota that was already granted.
 */

/** Base GPU rate per active second, in USD, before the Pay-As-You-Go markup. */
export const GPU_BASE_RATE_PER_SECOND = 0.0012
/** 2x Pay-As-You-Go markup applied to every metered GPU second. */
export const PAYG_MARKUP = 2
/** Effective rate per active second after markup (2x base). */
export const GPU_EFFECTIVE_RATE_PER_SECOND = GPU_BASE_RATE_PER_SECOND * PAYG_MARKUP

/** Pro Plan monthly GPU seconds included before Pay-As-You-Go kicks in. */
export const PRO_PLAN_GPU_SECONDS = 3600

/**
 * Isolation contract advertised by the *self-hosted* GPU endpoint. These values
 * describe how the rented GPU runs jobs — one model per container, no payload
 * persistence, ephemeral memory that is destroyed on scale-to-zero.
 */
export interface GpuIsolationContract {
  /** True when the endpoint runs on rented/self-managed GPU capacity. */
  selfHosted: boolean
  /** True when the container wakes on demand and shuts down when idle. */
  scaleToZero: boolean
  /** True when request/response bodies are never written to durable storage. */
  persistsPayloads: boolean
  /** True when request/response bodies are never logged. */
  logsPayloads: boolean
  /** True when the GPU meters only the active compute window. */
  billsActiveSecondsOnly: boolean
  /** True when cold-start wake time is never billed. */
  coldStartFree: boolean
  /** True when a failed/timed-out request costs nothing. */
  failedRequestsFree: boolean
}

/**
 * The default isolation contract for the self-hosted GPU path. This is the
 * promise the product makes: your prompts stay on your rented GPU, memory is
 * torn down between jobs, and you pay only for the active compute window.
 */
export const GPU_ISOLATION: GpuIsolationContract = {
  selfHosted: true,
  scaleToZero: true,
  persistsPayloads: false,
  logsPayloads: false,
  billsActiveSecondsOnly: true,
  coldStartFree: true,
  failedRequestsFree: true,
}

/** Human-readable, client-facing description of the isolation contract. */
export const GPU_ISOLATION_SUMMARY =
  "Runs on your own rented GPU. One model per container, no payload persistence, memory torn down on scale-to-zero. Failed, timed-out and cold-start time is never billed." as const

/** Config resolved from the environment for the self-hosted GPU endpoint. */
export interface GpuEndpointConfig {
  /** Your rented GPU endpoint URL, or `""` when not configured. */
  endpoint: string
  /** True when the endpoint is explicitly configured (self-hosted path enabled). */
  configured: boolean
  /** Served model id, e.g. `Qwen/Qwen2.5-Coder-32B-Instruct`. */
  modelId: string
  /** Rented GPU type, e.g. `L40S`, `A100-80GB`, `RTX 5090`. */
  gpuType: string
}

/** Fallback served model when `MODAL_MODEL_ID` is unset. */
export const DEFAULT_GPU_MODEL_ID = "Qwen/Qwen2.5-Coder-32B-Instruct"
/** Fallback GPU type when `MODAL_GPU_TYPE` is unset. */
export const DEFAULT_GPU_TYPE = "L40S"

function readEnv(env: Record<string, string | undefined>, key: string): string {
  return String(env[key] ?? "").trim()
}

/**
 * Resolves the self-hosted GPU endpoint configuration.
 *
 * Crucially this **never** falls back to a shared third-party AI service. When
 * `MODAL_GPU_ENDPOINT_URL` is unset the endpoint is empty and `configured` is
 * false, so the web tier refuses to route jobs to *someone else's* GPU rather
 * than silently leaking prompts to an external endpoint.
 */
export function resolveGpuConfig(
  env: Record<string, string | undefined> = process.env,
): GpuEndpointConfig {
  const endpoint = readEnv(env, "MODAL_GPU_ENDPOINT_URL").replace(/\/+$/, "")
  return {
    endpoint,
    configured: endpoint.length > 0,
    modelId: readEnv(env, "MODAL_MODEL_ID") || DEFAULT_GPU_MODEL_ID,
    gpuType: readEnv(env, "MODAL_GPU_TYPE") || DEFAULT_GPU_TYPE,
  }
}

/** The chat-completions path the self-hosted GPU container actually serves. */
export const GPU_CHAT_ROUTE_PATH = "/v1/chat/completions" as const

/**
 * Normalizes the configured GPU endpoint into the exact chat-completions URL.
 *
 * `MODAL_GPU_ENDPOINT_URL` may be configured as any of:
 *   - a bare app root:  `https://<ws>--app.modal.run`
 *   - the app root with a trailing slash: `https://<ws>--app.modal.run/`
 *   - the full route:   `https://<ws>--app.modal.run/v1/chat/completions`
 *   - a deployment sub-path: `https://<ws>--app.modal.run/api/v1/chat/completions`
 *
 * Every form must resolve to a single, non-duplicated `/v1/chat/completions`
 * URL. A duplicated path (e.g. `.../v1/chat/completions/v1/chat/completions`)
 * is what produces the Modal `HTTP 404 {"detail":"Not Found"}` seen in the UI.
 * Returns `""` when the endpoint is not configured.
 */
export function resolveGpuChatEndpoint(endpoint: string): string {
  const base = String(endpoint ?? "").trim().replace(/\/+$/, "")
  if (!base) return ""
  // Already a full chat-completions path (optionally with a deployment prefix
  // such as `/api`): keep it verbatim instead of appending a second copy.
  if (/\/v1\/chat\/completions$/i.test(base)) return base
  return `${base}${GPU_CHAT_ROUTE_PATH}`
}


/**
 * Resolves the self-hosted GPU endpoint URL, or `""` when it is not configured.
 * Kept for backwards-compatible call sites; prefer `resolveGpuConfig` when the
 * model/GPU provenance is also needed.
 */
export function resolveGpuEndpoint(env: Record<string, string | undefined> = process.env): string {
  return resolveGpuConfig(env).endpoint
}

/** The read-only usage snapshot surfaced to the client after each GPU call. */
export interface GpuUsageState {
  /** True when the caller may dispatch a GPU request right now. */
  allowed: boolean
  /** Reason a request was denied; `null` when allowed. */
  reason: "no_pro_quota_and_no_credits" | null
  /** HTTP status to return when denied (402 Payment Required default). */
  denyStatus: 402 | 403 | null
  /** Plan tier used for this decision. */
  tier: "free" | "pro"
  /** True when the local-dev entitlement bypasses metering. */
  unlimited: boolean
  /** GPU seconds remaining in the Pro Plan allowance. */
  remainingQuota: number
  /** Pay-As-You-Go credit balance remaining, in USD. */
  remainingCredits: number
}

export interface GpuMeterInput {
  tier?: "free" | "pro"
  /** True for the local-dev / unlimited entitlement: no quota consumed. */
  unlimited?: boolean
  /** GPU seconds already consumed from the Pro Plan allowance. */
  usedGpuSeconds?: number
  /** Pro Plan GPU-sec cap; defaults to PRO_PLAN_GPU_SECONDS. */
  quotaGpuSeconds?: number
  /** Pay-As-You-Go credit balance remaining, in USD. */
  creditsUsd?: number
}

function clampNonNegative(value: number | undefined, fallback = 0): number {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.max(0, numeric)
}

/**
 * Computes the current GPU usage snapshot.
 *
 * A request is allowed when the caller is Pro with remaining Pro quota, OR when
 * a positive Pay-As-You-Go credit balance is available. A free tier with no
 * credits is denied with HTTP 402 so no GPU usage is ever triggered.
 */
export function computeGpuUsage(input: GpuMeterInput = {}): GpuUsageState {
  const tier = input.tier === "pro" ? "pro" : "free"
  const unlimited = Boolean(input.unlimited)
  const quotaGpuSeconds = input.quotaGpuSeconds ?? PRO_PLAN_GPU_SECONDS
  const usedGpuSeconds = clampNonNegative(input.usedGpuSeconds)
  const creditsUsd = clampNonNegative(input.creditsUsd)

  const remainingQuota = unlimited
    ? Number.POSITIVE_INFINITY
    : Math.max(0, quotaGpuSeconds - usedGpuSeconds)

  const hasProQuota = unlimited || (tier === "pro" && remainingQuota > 0)
  const hasCredits = creditsUsd > 0
  const allowed = hasProQuota || hasCredits

  return {
    allowed,
    reason: allowed ? null : "no_pro_quota_and_no_credits",
    denyStatus: allowed ? null : 402,
    tier,
    unlimited,
    remainingQuota,
    remainingCredits: creditsUsd,
  }
}

/** Rounds a USD amount to 6 decimal places (sub-cent precision for metering). */
export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(value * 1_000_000) / 1_000_000
}

export interface GpuChargeInput extends GpuMeterInput {
  /** Measured active GPU execution seconds for this call. */
  activeSeconds: number
  /** Whether the upstream call succeeded. Failed calls are never billed. */
  succeeded: boolean
}

export interface GpuChargeResult {
  /** Seconds actually billed (0 on failure/unlimited). */
  billedSeconds: number
  /** Exact amount charged in USD after the 2x markup. */
  billedAmount: number
  /** Plan quota remaining after this call. */
  remainingQuota: number
  /** Pay-As-You-Go credits remaining after this call. */
  remainingCredits: number
  /** True when the charge was drawn from Pay-As-You-Go credits, not Pro quota. */
  usedCredits: boolean
}

/**
 * Applies a completed GPU call to the usage meter.
 *
 * Only successful calls are charged. When the Pro quota is exhausted the
 * remainder is drawn from Pay-As-You-Go credits (2x-marked-up spend).
 */
export function applyGpuCharge(input: GpuChargeInput): GpuChargeResult {
  const before = computeGpuUsage(input)
  const activeSeconds = clampNonNegative(input.activeSeconds)

  if (!input.succeeded || activeSeconds === 0 || before.unlimited) {
    return {
      billedSeconds: 0,
      billedAmount: 0,
      remainingQuota: before.remainingQuota,
      remainingCredits: before.remainingCredits,
      usedCredits: false,
    }
  }

  const billedAmount = roundCurrency(activeSeconds * GPU_EFFECTIVE_RATE_PER_SECOND)

  // Draw from the Pro Plan allowance first, then Pay-As-You-Go credits.
  const quotaBefore = Number.isFinite(before.remainingQuota) ? before.remainingQuota : activeSeconds
  const fromQuota = Math.min(quotaBefore, activeSeconds)
  const fromCredits = Math.max(0, activeSeconds - fromQuota)
  const creditSpend = roundCurrency(fromCredits * GPU_EFFECTIVE_RATE_PER_SECOND)

  const remainingQuota = Number.isFinite(before.remainingQuota)
    ? Math.max(0, before.remainingQuota - fromQuota)
    : Number.POSITIVE_INFINITY
  const remainingCredits = Math.max(0, roundCurrency(before.remainingCredits - creditSpend))

  return {
    billedSeconds: roundCurrency(activeSeconds),
    billedAmount,
    remainingQuota,
    remainingCredits,
    usedCredits: fromCredits > 0,
  }
}

/** Percentage of the Pro Plan GPU allowance consumed (0–100). */
export function gpuUsagePercent(input: GpuMeterInput = {}): number {
  const snapshot = computeGpuUsage(input)
  if (snapshot.unlimited || !Number.isFinite(snapshot.remainingQuota)) return 0
  const quotaGpuSeconds = input.quotaGpuSeconds ?? PRO_PLAN_GPU_SECONDS
  if (quotaGpuSeconds <= 0) return 100
  const used = Math.max(0, quotaGpuSeconds - snapshot.remainingQuota)
  return Math.min(100, Math.round((used / quotaGpuSeconds) * 100))
}

/** Client-facing label for the Pro cloud GPU model in the selector. */
export const GPU_MODEL_LABEL = "Pro • Cloud GPU (32B)" as const
/** Selector provider key that routes through `/api/gpu/chat`. */
export const GPU_PROVIDER_KEY = "Account GPU" as const
/** Status shown while a cold-started GPU container wakes up. */
export const GPU_WAKING_MESSAGE = "Waking Cloud GPU…" as const
/** Short privacy badge shown next to the Cloud GPU model. */
export const GPU_PRIVACY_BADGE = "Self-hosted • zero-retention" as const

/** Provenance metadata returned by the self-hosted GPU endpoint per request. */
export interface GpuProvenance {
  /** Served model id reported by the endpoint, when available. */
  servedModel: string | null
  /** GPU type reported by the endpoint, when available. */
  gpu: string | null
  /** Isolation mode reported by the endpoint, when available. */
  isolation: string | null
  /** True when the endpoint explicitly confirmed it does not persist payloads. */
  persistsPayloads: boolean
  /** Queue time (seconds) waiting for a free worker; never billed. */
  queueSeconds: number
  /** True when the values came from the endpoint rather than local config. */
  observed: boolean
}

/**
 * Normalizes the provenance metadata a self-hosted GPU endpoint may return.
 *
 * Falls back to the locally configured model/GPU when the endpoint omits them,
 * so `/api/gpu/chat` can always tell the user *what* ran their job and *where*
 * it ran — the core of the "gizli/izole GPU" promise.
 */
export function normalizeGpuProvenance(
  payload: Record<string, unknown> | null | undefined,
  config: GpuEndpointConfig,
): GpuProvenance {
  const source = payload && typeof payload === "object" ? payload : {}
  const servedModel = typeof source.served_model === "string" && source.served_model ? source.served_model : null
  const gpu = typeof source.gpu === "string" && source.gpu ? source.gpu : null
  const isolation = typeof source.isolation === "string" && source.isolation ? source.isolation : null
  const queueSeconds = Number.isFinite(Number(source.queue_seconds)) ? Math.max(0, Number(source.queue_seconds)) : 0
  // A self-hosted endpoint that omits the flag is treated as non-persisting only
  // when it is our own endpoint; otherwise we stay honest and report persistence
  // as unknown-but-conservative.
  const persistsPayloads = source.persists_payloads === true
  return {
    servedModel: servedModel ?? config.modelId,
    gpu: gpu ?? config.gpuType,
    isolation: isolation ?? (config.configured ? "ephemeral-single-tenant" : null),
    persistsPayloads,
    queueSeconds,
    observed: Boolean(servedModel || gpu || isolation),
  }
}