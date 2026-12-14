/**
 * Structured task/checkpoint persistence outside ephemeral chat history.
 *
 * Multi-step agent plans persist here so they survive context drift and
 * can be resumed or debugged across turns. Stored in localStorage (client
 * side) — the Electron main process can mirror this to disk if needed.
 */

import { readStorage, removeStorage, writeStorage } from "./storage-keys"

export type TaskStatus = "pending" | "in_progress" | "completed" | "blocked" | "failed"

export interface TaskStep {
  id: string
  title: string
  targetFile?: string
  action: "read_file" | "write_file" | "patch_file" | "run_command" | "verify"
  status: TaskStatus
  attempts: number
  maxAttempts: number
  result?: string
  error?: string
  createdAt: number
  updatedAt: number
}

export interface TaskCheckpoint {
  id: string
  workspaceRoot: string
  modelName: string
  modelTier: "compact-8b" | "capable"
  userPrompt: string
  status: TaskStatus
  steps: TaskStep[]
  verificationCommand?: string
  lastVerificationExitCode?: number | null
  createdAt: number
  updatedAt: number
}

const TASK_STATE_KEY = "turaen_task_state"

/** Load the current task checkpoint from localStorage. */
export function loadTaskCheckpoint(): TaskCheckpoint | null {
  const raw = readStorage(TASK_STATE_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as TaskCheckpoint
  } catch {
    return null
  }
}

/** Save a task checkpoint to localStorage. */
export function saveTaskCheckpoint(checkpoint: TaskCheckpoint): void {
  const next = { ...checkpoint, updatedAt: Date.now() }
  // Best-effort persistence; `writeStorage` never throws on quota/security errors
  // so a large checkpoint can never freeze the agent loop.
  writeStorage(TASK_STATE_KEY, JSON.stringify(next))
}

/** Clear the current task checkpoint. */
export function clearTaskCheckpoint(): void {
  removeStorage(TASK_STATE_KEY)
}

/** Create a new task checkpoint. */
export function createTaskCheckpoint(
  workspaceRoot: string,
  modelName: string,
  modelTier: "compact-8b" | "capable",
  userPrompt: string,
  steps: TaskStep[],
  verificationCommand?: string,
): TaskCheckpoint {
  return {
    id: `task-${Date.now()}`,
    workspaceRoot,
    modelName,
    modelTier,
    userPrompt,
    status: "in_progress",
    steps,
    verificationCommand,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
}

/** Update a single step within the checkpoint. */
export function updateStepInCheckpoint(
  checkpoint: TaskCheckpoint,
  stepId: string,
  updates: Partial<TaskStep>,
): TaskCheckpoint {
  return {
    ...checkpoint,
    steps: checkpoint.steps.map((s) =>
      s.id === stepId ? { ...s, ...updates, updatedAt: Date.now() } : s
    ),
  }
}

/** Mark the entire task as completed or blocked. */
export function finalizeCheckpoint(
  checkpoint: TaskCheckpoint,
  status: TaskStatus,
): TaskCheckpoint {
  return { ...checkpoint, status, updatedAt: Date.now() }
}
