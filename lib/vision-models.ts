/**
 * Vision-capability detection for local Ollama models.
 *
 * Ollama exposes vision through the `images` array on a chat message, but only
 * multimodal families read it. Sending images to a text-only model either fails
 * silently (the model ignores them) or throws, so the UI needs a deterministic
 * answer before dispatching.
 *
 * This module is intentionally dependency-free so client components, the route
 * handler and the Electron main process can all share one source of truth.
 */

/**
 * Substring patterns for known multimodal local families. Kept deliberately
 * narrow: a false positive would send images to a text-only model, which is
 * worse than asking the user to pick a vision model explicitly.
 */
const VISION_MODEL_PATTERNS: RegExp[] = [
  /llava/i,
  /bakllava/i,
  /moondream/i,
  /llama3\.2-vision/i,
  /\bllama-?3\.2\b.*vision/i,
  /qwen2\.5-?vl/i,
  /qwen2-?vl/i,
  /\bqwen3-?vl/i,
  /minicpm-?v/i,
  /gemma3/i,
  /\bgemma-?3/i,
  /granite3\.\d+-vision/i,
  /\bpixtral\b/i,
  /\bmllama\b/i,
  /\bvision\b/i,
]

/** Human-readable names for the recommended local vision models. */
export const RECOMMENDED_VISION_MODELS = ["llava:7b", "llama3.2-vision:11b", "qwen2.5-vl:7b"] as const

/** True when the local model can read the `images` array. */
export function isVisionCapableModel(modelName: string | undefined | null): boolean {
  const value = String(modelName ?? "").trim()
  if (!value) return false
  return VISION_MODEL_PATTERNS.some((pattern) => pattern.test(value))
}

/**
 * Actionable message shown when images are attached to a non-vision model.
 * The model name and concrete alternatives are included so the user can act.
 */
export function visionModelRequiredMessage(modelName: string | undefined | null): string {
  const name = String(modelName ?? "").trim() || "the selected local model"
  return (
    `'${name}' cannot read images. Attached screenshots/photos require a vision-capable local model ` +
    `(for example ${RECOMMENDED_VISION_MODELS.join(", ")}). ` +
    `Pick a vision model in the model dropdown, or remove the attached images to continue with text only.`
  )
}