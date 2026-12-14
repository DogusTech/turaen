/**
 * Two-Layer Reliability Architecture — Layer 1: Pre-Flight Prompt Guard
 *
 * Zero-latency synchronous heuristic analyzer that detects execution/hallucination
 * risks before a prompt is dispatched to the local model. Never blocks well-scoped
 * prompts; only flags vague/compound/unsafe requests for refinement.
 */

import { type ModelCapabilityProfile, getModelCapabilityProfile } from "./model-capabilities"

export type PromptRisk = "low" | "medium" | "high"

export type PromptReadiness = {
  risk: PromptRisk
  reasons: string[]
  isVague: boolean
  isCompound: boolean
  isMissingVerification: boolean
  isOnCompactModel: boolean
  modelCapability: ModelCapabilityProfile
}

/** Broad unanchored scope markers (no target files/symbols/concrete actions). */
const VAGUE_PATTERNS = [
  /\bfix everything\b/i,
  /\bfix all\b/i,
  /\boptimize (the )?(app|code|project)\b/i,
  /\bclean up (the )?(code|app|project)\b/i,
  /\bcheck errors and fix\b/i,
  /\breview (the )?(code|app|project)\b/i,
  /\bmake it better\b/i,
  /\bimprove performance\b/i,
  /\brefactor everything\b/i,
  /\bscan and fix\b/i,
]

/** Multi-step action chains (3+ distinct verbs/actions). */
const MULTI_STEP_VERBS = [
  /inspect/i, /read/i, /refactor/i, /rewrite/i, /edit/i, /modify/i, /create/i,
  /write/i, /delete/i, /remove/i, /test/i, /build/i, /run/i, /execute/i,
  /verify/i, /check/i, /fix/i, /patch/i, /commit/i, /push/i, /deploy/i,
]

/** Verification criteria markers. */
const VERIFICATION_PATTERNS = [
  /tsc/i, /typecheck/i, /build/i, /npm run/i, /verify/i, /test/i, /lint/i,
  /output/i, /exit code/i, /compiles?/i,
]

function countDistinctActionVerbs(text: string): number {
  const lower = text.toLowerCase()
  return MULTI_STEP_VERBS.filter((re) => re.test(lower)).length
}

function hasTargetSpecificity(text: string): boolean {
  // Target: file paths, code symbols, concrete nouns with context
  return (
    /\b[a-zA-Z0-9_/-]+\.(ts|tsx|js|jsx|json|md|py|go|rs|java|cpp|css|html)\b/i.test(text) ||
    /@\w+/i.test(text) ||
    /\b(import|export|const|let|function|class|interface|type)\s+\w+/i.test(text) ||
    /\b(path|file|directory|folder|component|module|script)\b/i.test(text)
  )
}

/**
 * Analyzes a prompt for execution risk before dispatch. Returns a readiness
 * assessment with reasons and risk level. Zero-latency — pure string matching.
 */
export function analyzePromptReadiness(
  prompt: string,
  modelName: string,
  hasAttachedFiles: boolean,
  modelCapability: ModelCapabilityProfile = getModelCapabilityProfile(modelName),
): PromptReadiness {
  const reasons: string[] = []
  let risk: PromptRisk = "low"

  const isVague = !hasTargetSpecificity(prompt) && VAGUE_PATTERNS.some((re) => re.test(prompt))
  const distinctActions = countDistinctActionVerbs(prompt)
  const isOnCompactModel = modelCapability.tier === "compact-8b"
  // Compact models cannot reliably sequence multiple actions in one turn.
  const isCompound =
    distinctActions >= (modelCapability.forceSequentialSingleFile ? 2 : 3) &&
    modelCapability.forceSequentialSingleFile &&
    !hasAttachedFiles
  const requestsCodeChange = /\b(edit|modify|change|update|create|write|fix|patch|rewrite|implement|apply)\b/i.test(prompt)
  const isMissingVerification = requestsCodeChange && !VERIFICATION_PATTERNS.some((re) => re.test(prompt))

  if (isVague) {
    reasons.push("Broad unanchored scope — no target files, symbols, or concrete actions identified.")
    risk = "high"
  }

  if (isCompound) {
    reasons.push(
      `Compound multi-step request (${distinctActions} actions) on compact local model "${modelName}" — ` +
        "high risk of skipped tool calls. Break into sequential single-file steps.",
    )
    risk = "high"
  } else if (distinctActions >= 2 && isOnCompactModel) {
    reasons.push(`Multi-step request on compact local model — may skip tool calls without refinement.`)
    if (risk === "low") risk = "medium"
  }

  if (isMissingVerification) {
    reasons.push("Code modification requested with no build/typecheck/verification constraint — edits may go unverified.")
    if (risk === "low") risk = "medium"
  }

  return {
    risk,
    reasons,
    isVague,
    isCompound,
    isMissingVerification,
    isOnCompactModel,
    modelCapability,
  }
}

/** Safe read-only verification commands the system can execute directly as fallback. */
const SAFE_VERIFICATION_COMMANDS = [
  { pattern: /npx tsc --noEmit/i, command: "npx tsc --noEmit --pretty false" },
  { pattern: /npm run build/i, command: "npm run build" },
  { pattern: /git status/i, command: "git status" },
  { pattern: /git diff/i, command: "git diff" },
]

/**
 * Rewrites a risky prompt into a crisp, user-voice engineering request.
 * Preserves the user's intent while adding concrete verification and
 * forbidding unrequested git commits, without system-prompt boilerplate.
 */
export function refinePromptForExecution(
  prompt: string,
  _workspaceName: string,
  _modelName: string,
  modelCapability: ModelCapabilityProfile = getModelCapabilityProfile(_modelName),
): string {
  const trimmed = prompt.trim()
  const safeCmd = SAFE_VERIFICATION_COMMANDS.find((c) => c.pattern.test(trimmed))
  const verifyCmd = safeCmd ? safeCmd.command : "npx tsc --noEmit"

  const intentLower = trimmed.toLowerCase()
  const isInspectOnly =
    /\b(inspect|check|review|look at|examine|audit)\b/i.test(intentLower) &&
    !/\b(edit|modify|change|fix|create|write|delete|remove|patch|rewrite|optimize|clean|refactor|improve)\b/i.test(intentLower)
  const isFileChange =
    /\b(edit|modify|change|fix|create|write|delete|remove|patch|rewrite|update|apply|implement|optimize|clean|refactor|improve)\b/i.test(intentLower)
  const isCommand =
    /\b(run|execute|command|terminal|tsc|build|npm|node|test|verify|check)\b/i.test(intentLower)

  const singleFileRule =
    "Read each affected file with <read_file> before changing it. Make exactly ONE focused file change per step, " +
    `then run \`${verifyCmd}\` to verify. Do not guess file paths, exported symbols, props, or env vars—inspect first. ` +
    "Define any new type's fields explicitly, and read the file again before referencing it elsewhere. " +
    "Do not run git commit."

  if (isInspectOnly) {
    return `Read the relevant workspace files first, then run \`${verifyCmd}\` and report the exact output and exit code. Do not guess file paths or exported symbols—inspect before you conclude.`
  }

  if (isFileChange) {
    if (modelCapability.forceSequentialSingleFile) {
      return `Compact local model (${modelCapability.label}): ${singleFileRule} This model reliably handles one file per turn—do not attempt multiple files in a single generation.`
    }
    return `${singleFileRule} You may coordinate across multiple files, but verify each change with \`${verifyCmd}\` before moving on.`
  }

  if (isCommand) {
    return `Run \`${verifyCmd}\` in the workspace and report the exact output and exit code. Do not invent command output.`
  }

  if (modelCapability.forceSequentialSingleFile) {
    return `Compact local model (${modelCapability.label}): Read the relevant files for "${trimmed}" with <read_file> before changing anything. Apply one focused verified change at a time, verify with \`${verifyCmd}\`, and summarize the result without running git commit. Do not attempt multiple files in one turn.`
  }

  return `Read the relevant files for "${trimmed}" with <read_file> before changing anything. Apply one focused verified change at a time, verify with \`${verifyCmd}\`, and summarize the result without running git commit.`
}

export { SAFE_VERIFICATION_COMMANDS }
