/**
 * External Verification Gate — the model's self-assessment is never trusted
 * alone for task completion. Every code edit is verified by running the
 * project's typecheck/build/test command, and failures are fed back into
 * the loop until fixed or the step budget is exhausted.
 */

import { AgentBridge } from "@/app/utils/agent-bridge"
import { SAFE_VERIFICATION_COMMANDS } from "./prompt-guard"

export type VerificationVerdict = "passed" | "failed" | "blocked" | "skipped"

export interface VerificationGateResult {
  verdict: VerificationVerdict
  command: string
  exitCode: number | null
  stdout: string
  stderr: string
  /** Structured compiler/test errors for feeding back into the model loop. */
  diagnostics: string[]
  /** Whether the agent should keep repairing (true) or emit TASK_BLOCKED (false). */
  shouldRepair: boolean
  /** Human-readable completion contract statement. */
  completionStatement: string
}

const MAX_REPAIR_PASSES = 2

export { MAX_REPAIR_PASSES }

/**
 * Runs the verification gate after code files are modified.
 * Returns a structured result that the agent loop uses to decide:
 *   - passed   → emit final completion
 *   failed     → feed diagnostics back, repair (up to MAX_REPAIR_PASSES)
 *   blocked    → emit TASK_BLOCKED with exact failure diagnostics
 */
export async function runVerificationGate(
  workspaceRoot: string,
  verificationCommand: string,
  repairPassesAlreadyUsed = 0,
): Promise<VerificationGateResult> {
  const exitCode = await runCommandWithCapture(workspaceRoot, verificationCommand)
  const stdout = exitCode.stdout
  const stderr = exitCode.stderr
  const code = exitCode.code

  const passed = code === 0
  const diagnostics = extractDiagnostics(stdout + "\n" + stderr)
  const shouldRepair = !passed && repairPassesAlreadyUsed < MAX_REPAIR_PASSES

  let verdict: VerificationVerdict
  let completionStatement: string

  if (passed) {
    verdict = "passed"
    completionStatement = `TASK_COMPLETE: \`${verificationCommand}\` exited with code 0 — all checks passed.`
  } else if (shouldRepair) {
    verdict = "failed"
    completionStatement = `TASK_IN_PROGRESS: \`${verificationCommand}\` exited with code ${code}. ${diagnostics.length} issue(s) detected — feeding back for repair (pass ${repairPassesAlreadyUsed + 1}/${MAX_REPAIR_PASSES}).`
  } else {
    verdict = "blocked"
    completionStatement = `TASK_BLOCKED: \`${verificationCommand}\` exited with code ${code} after ${MAX_REPAIR_PASSES} repair passes. Unresolved:\n${diagnostics.slice(0, 8).join("\n")}`
  }

  return {
    verdict,
    command: verificationCommand,
    exitCode: code,
    stdout,
    stderr,
    diagnostics,
    shouldRepair,
    completionStatement,
  }
}

/** Detects the project's verification command from the user prompt. */
export function detectVerificationCommand(userPrompt: string): string | null {
  const match = SAFE_VERIFICATION_COMMANDS.find((c) => c.pattern.test(userPrompt))
  return match ? match.command : null
}

/** Extracts structured diagnostics (file:line:col - message) from tsc/ESLint output. */
function extractDiagnostics(output: string): string[] {
  const lines = output.split(/\r?\n/)
  const diagnostics: string[] = []
  const diagRe = /^(.*?\.tsx?)\s*\((\d+),(\d+)\):\s*(error|warning)\s+(TS\d+|[A-Z-]+)\s*:\s*(.*)$/i
  lines.forEach((line) => {
    const m = diagRe.exec(line)
    if (m) {
      diagnostics.push(`${m[1]}:${m[2]}:${m[3]} ${m[4]} ${m[5]}`)
    } else if (/error\s*:\s*/i.test(line) || /failed/i.test(line)) {
      diagnostics.push(line.trim().slice(0, 200))
    }
  })
  return diagnostics.slice(0, 20)
}

/** Runs a command and captures stdout/stderr/exit code. */
async function runCommandWithCapture(
  workspaceRoot: string,
  command: string,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  try {
    const result = await AgentBridge.runCommandInWorkspace(workspaceRoot, command)
    return {
      code: typeof result.exitCode === "number" ? result.exitCode : null,
      stdout: result.stdout || result.content || result.text || "",
      stderr: result.stderr || result.error || "",
    }
  } catch (err: any) {
    return { code: null, stdout: "", stderr: err?.message || String(err) }
  }
}
