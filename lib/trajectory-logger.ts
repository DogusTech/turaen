/**
 * Structured append-only trajectory logging.
 *
 * Records every agent step: model profile, tool calls, latency, token/cost
 * estimate, verification exit code. Failed runs can be debugged and
 * benchmarked against successful ones. Stored in localStorage (client side).
 */

import { readStorage, writeStorage } from "./storage-keys"

export interface TrajectoryStep {
  id: string
  ts: number
  modelName: string
  modelTier: "compact-8b" | "capable"
  tool: string
  toolInput: Record<string, unknown>
  toolOutput?: Record<string, unknown>
  latencyMs: number
  tokenEstimate?: { input: number; output: number }
  verificationExitCode?: number | null
  ok: boolean
  error?: string
}

export interface TrajectoryLog {
  runId: string
  workspaceRoot: string
  userPrompt: string
  startedAt: number
  endedAt?: number
  steps: TrajectoryStep[]
  finalVerdict?: "passed" | "failed" | "blocked"
}

const TRAJECTORY_KEY = "turaen_trajectory_log"

/** Keep the persisted log bounded so tool stdout never blows the localStorage quota. */
const MAX_TRAJECTORY_RUNS = 25
const MAX_STEPS_PER_RUN = 200
const MAX_TOOL_OUTPUT_CHARS = 2_000

/** Clamp oversized tool output inside a step before it is persisted. */
function capStepOutput(step: TrajectoryStep): TrajectoryStep {
  if (!step.toolOutput || typeof step.toolOutput !== "object") return step
  const capped: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(step.toolOutput)) {
    if (typeof value === "string" && value.length > MAX_TOOL_OUTPUT_CHARS) {
      capped[key] = `${value.slice(0, MAX_TOOL_OUTPUT_CHARS)}… [truncated]`
    } else {
      capped[key] = value
    }
  }
  return { ...step, toolOutput: capped }
}

/** Persist the (already-bounded) log array without ever throwing. */
function persistLogs(logs: TrajectoryLog[]): void {
  const bounded = logs.slice(-MAX_TRAJECTORY_RUNS).map((log) => ({
    ...log,
    steps: log.steps.slice(-MAX_STEPS_PER_RUN).map(capStepOutput),
  }))
  writeStorage(TRAJECTORY_KEY, JSON.stringify(bounded))
}

/** Load all trajectory logs. */
export function loadTrajectoryLogs(): TrajectoryLog[] {
  const raw = readStorage(TRAJECTORY_KEY)
  if (!raw) return []
  try {
    return JSON.parse(raw) as TrajectoryLog[]
  } catch {
    return []
  }
}

/** Append a step to the active (most recent) trajectory log. */
export function appendTrajectoryStep(step: Omit<TrajectoryStep, "id" | "ts">): void {
  const logs = loadTrajectoryLogs()
  const active = logs[logs.length - 1]
  if (!active) return
  const next: TrajectoryStep = {
    id: `step-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ts: Date.now(),
    ...step,
  }
  active.steps.push(next)
  persistLogs(logs)
}

/** Start a new trajectory log for a run. */
export function startTrajectoryRun(
  runId: string,
  workspaceRoot: string,
  userPrompt: string,
  modelName: string,
  modelTier: "compact-8b" | "capable",
): void {
  const logs = loadTrajectoryLogs()
  const next: TrajectoryLog = {
    runId,
    workspaceRoot,
    userPrompt,
    startedAt: Date.now(),
    steps: [],
  }
  logs.push(next)
  persistLogs(logs)
}

/** Finalize the active trajectory log with a verdict. */
export function finalizeTrajectoryRun(
  runId: string,
  verdict: "passed" | "failed" | "blocked",
): void {
  const logs = loadTrajectoryLogs()
  const active = logs[logs.length - 1]
  if (!active || active.runId !== runId) return
  active.endedAt = Date.now()
  active.finalVerdict = verdict
  persistLogs(logs)
}

/** Token estimate helpers for logging. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 2.5)
}
