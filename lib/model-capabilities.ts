/**
 * Model capability boundaries for the local agent.
 *
 * Compact 8B-class local models (qwen3:8b, llama3.2, codegemma:7b) have
 * small context windows and weak multi-step reasoning. They should be
 * strictly limited to one focused file change per turn with concise,
 * unambiguous instructions and targeted verification.
 *
 * Stronger models (frontier cloud, larger local models) can handle
 * multi-file orchestration and complex reasoning.
 */

export type ModelTier = "compact-8b" | "capable"

/**
 * Sole approved cloud `capable` model.
 *
 * DeepSeek-V4.1-Flash is served from the deployed Azure AI Foundry resource
 * `Turaen-EU` (552B MoE, 1M token context window, 128k max output tokens).
 * No other cloud deployment is approved: zero-quota or unavailable
 * deployments must never be routable, otherwise the agent can silently fail.
 */
export const ALLOWED_CLOUD_MODEL = "DeepSeek-V4.1-Flash" as const

/** Human readable selector label for the approved cloud model. */
export const ALLOWED_CLOUD_MODEL_LABEL = "DeepSeek-V4.1-Flash (Azure Foundry)" as const

/** Default Azure AI Foundry v1 OpenAI-compatible endpoint for the Turaen-EU resource. */
export const AZURE_FOUNDRY_DEFAULT_ENDPOINT =
  "https://turaen-eu.services.ai.azure.com/openai/v1/chat/completions" as const

/** Total context window (tokens) advertised by DeepSeek-V4.1-Flash. */
export const AZURE_FOUNDRY_CONTEXT_WINDOW = 1_000_000 as const

/** Maximum output tokens DeepSeek-V4.1-Flash may emit per completion. */
export const AZURE_FOUNDRY_MAX_OUTPUT_TOKENS = 128_000 as const

/** Approximate total parameter count (Mixture-of-Experts) for telemetry/UI copy. */
export const AZURE_FOUNDRY_PARAMETER_COUNT = "552B MoE" as const

/**
 * GPT-6.2 Astra — the second approved cloud model.
 *
 * Served through the Azure OpenAI **Responses** surface (not the legacy
 * chat-completions `v1` surface). Its endpoint is read strictly from the
 * `AZURE_OPENAI_RESPONSES_ENDPOINT` environment variable; the deployment is
 * selected with the `model` field (`gpt-6.2-astra`). No endpoint or key is ever
 * hardcoded.
 */
export const AZURE_RESPONSES_MODEL = "gpt-6.2-astra" as const

/** Environment variable that holds the Azure OpenAI Responses endpoint URL. */
export const AZURE_OPENAI_RESPONSES_ENDPOINT_ENV = "AZURE_OPENAI_RESPONSES_ENDPOINT" as const

/** Human readable selector label for GPT-6.2 Astra. */
export const AZURE_RESPONSES_MODEL_LABEL = "GPT-6.2 Astra" as const

/** Advertised context window for GPT-6.2 Astra (tokens). */
export const AZURE_RESPONSES_CONTEXT_WINDOW = 200_000 as const

/** Maximum output tokens GPT-6.2 Astra may emit per completion. */
export const AZURE_RESPONSES_MAX_OUTPUT_TOKENS = 64_000 as const

/**
 * Returns true only for the approved GPT-6.2 Astra model id.
 *
 * Matching is case-insensitive, ignores surrounding whitespace, and accepts the
 * UI display label (`GPT-6.2 Astra`) so selector labels and payload ids
 * converge on the same deployment.
 */
export function isAstraModel(modelName: string): boolean {
  const value = normalizeCloudModelId(modelName)
  if (!value) return false
  return value === AZURE_RESPONSES_MODEL.toLowerCase() || value === AZURE_RESPONSES_MODEL_LABEL.toLowerCase()
}

/**
 * Returns true only for the single approved cloud model id.
 *
 * Matching is case-insensitive and ignores surrounding whitespace so that
 * selector labels, env-provided ids and payload model names all converge on
 * the same deployment. The display label
 * (`DeepSeek-V4.1-Flash (Azure Foundry)`) is accepted as well.
 */
export function isAllowedCloudModel(modelName: string): boolean {
  const value = normalizeCloudModelId(modelName)
  if (!value) return false
  const id = ALLOWED_CLOUD_MODEL.toLowerCase()
  return value === id || value.startsWith(`${id} (`)
}

/** Canonical lowercase comparison key for a cloud model identifier. */
export function normalizeCloudModelId(modelName: string): string {
  return String(modelName ?? "").trim().toLowerCase()
}

/**
 * True when the given model id/label refers to the Azure Foundry cloud model.
 *
 * Accepts both the raw deployment id (`DeepSeek-V4.1-Flash`) and the UI label
 * (`DeepSeek-V4.1-Flash (Azure Foundry)`), plus the legacy aliases that older
 * sessions still carry in persisted chat state.
 */
export function isAzureFoundryModel(modelName: string): boolean {
  const value = normalizeCloudModelId(modelName)
  if (!value) return false
  if (value === ALLOWED_CLOUD_MODEL.toLowerCase()) return true
  if (value.startsWith(`${ALLOWED_CLOUD_MODEL.toLowerCase()} (`)) return true
  return LEGACY_CLOUD_ALIASES.has(value)
}

/**
 * Legacy cloud identifiers that must keep routing to the approved Foundry
 * deployment instead of a retired Azure VM Ollama endpoint.
 */
const LEGACY_CLOUD_ALIASES = new Set<string>([
  "azure enterprise cloud (llama 3.2)",
  "ideaai hybrid engine (pro)",
  "turaen hybrid engine (pro)",
  "turaen cloud",
])

export interface ModelCapabilityProfile {
  tier: ModelTier
  /** Max focused file changes the model should attempt in a single turn. */
  maxFilesPerStep: number
  /** Whether multi-file orchestration across a single generation is recommended. */
  supportsMultiFileOrchestration: boolean
  /** Whether complex multi-step reasoning without intermediate verification is recommended. */
  supportsComplexOrchestration: boolean
  /** Recommended instruction style for this model class. */
  instructionStyle: "concise" | "detailed"
  /** Whether execution should be forced into sequential single-file steps. */
  forceSequentialSingleFile: boolean
  /** Whether to run verification after every file change (false = once per turn). */
  verifyEveryChange: boolean
  /** Human-readable label for UI. */
  label: string
}

/** Compact local model families that need strict single-file guardrails. */
const COMPACT_MODEL_PATTERNS = [
  /qwen3:8b/i,
  /llama3\.2/i,
  /codegemma:7b/i,
  /codegemma/i,
  /\b8b\b/i,
  /\b7b\b/i,
  /qwen2\.5-coder:3b/i,
]

const COMPACT_PROFILE: ModelCapabilityProfile = {
  tier: "compact-8b",
  maxFilesPerStep: 1,
  supportsMultiFileOrchestration: false,
  supportsComplexOrchestration: false,
  instructionStyle: "concise",
  forceSequentialSingleFile: true,
  verifyEveryChange: false,
  label: "Compact local (8B)",
}

const CAPABLE_PROFILE: ModelCapabilityProfile = {
  tier: "capable",
  maxFilesPerStep: 5,
  supportsMultiFileOrchestration: true,
  supportsComplexOrchestration: true,
  instructionStyle: "detailed",
  forceSequentialSingleFile: false,
  verifyEveryChange: true,
  label: "Capable model",
}

function matchesAny(patterns: RegExp[], value: string): boolean {
  return patterns.some((re) => re.test(value))
}

/**
 * Returns the capability profile for a given model name. Falls back to
 * compact-8b for unknown local models so they stay within safe bounds.
 */
export function getModelCapabilityProfile(modelName: string): ModelCapabilityProfile {
  if (!modelName) return COMPACT_PROFILE
  if (matchesAny(COMPACT_MODEL_PATTERNS, modelName)) return COMPACT_PROFILE
  return CAPABLE_PROFILE
}

/** True when the model is a compact 8B-class local model. */
export function isCompactModel(modelName: string): boolean {
  return getModelCapabilityProfile(modelName).tier === "compact-8b"
}
