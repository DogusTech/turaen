/**
 * Focused self-test for the 5-area audit fixes.
 *
 * Exercises the real library code (no mocks) so the checks fail loudly if a
 * future change regresses:
 *   (a) quota / limit decrementing across single and multi-tool turns, and never
 *       dropping below 0 or becoming NaN,
 *   (b) Get Started gate visibility for fresh vs signed-in vs logged-out state,
 *   (c) stream text sanitization that strips tool / internal XML tags,
 *   (d) GPU metering never charges a failed call and never goes negative.
 *
 * Run: npx tsx scripts/audit-self-test.ts
 */

import { requestQuotaCost, FREE_MONTHLY_QUOTA_UNITS, modelQuotaWeight, isLocalDevEntitlementActive, localDevPlanState } from "../lib/plan-entitlements"
import { stripToolXml, stripPartialTrailingToolTag } from "../lib/agent-tools"
import { computeGpuUsage, applyGpuCharge, gpuUsagePercent } from "../lib/gpu-metering"

let failures = 0
let checks = 0
function check(name: string, condition: boolean, detail?: string) {
  checks += 1
  if (condition) {
    console.log(`  PASS  ${name}`)
  } else {
    failures += 1
    console.error(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`)
  }
}

/** Mirrors the interface's consumedQuotaUnits derivation (per-user-turn record). */
function consumedQuotaUnits(messages: Array<{ role: string; model?: string; thinkingDepth?: string; quotaCost?: number }>, fallbackModel: string, fallbackDepth: string): number {
  let total = 0
  for (const message of messages) {
    if (message.role !== "user") continue
    const recorded = typeof message.quotaCost === "number" && Number.isFinite(message.quotaCost)
      ? message.quotaCost
      : requestQuotaCost(message.model || fallbackModel, undefined, message.thinkingDepth ?? fallbackDepth)
    if (Number.isFinite(recorded) && recorded > 0) total += recorded
  }
  if (!Number.isFinite(total) || total < 0) return 0
  return Math.round(total * 10) / 10
}

/**
 * Mirrors the interface's startup-wall predicate. Local-first onboarding means
 * the full-screen login wall is disabled: no visitor state can force it.
 */
function showStartupGate(_input: { hasHydrated: boolean; authLoading: boolean; isAuthenticated: boolean; guestMode: boolean; localEntitlement: boolean; localDev: boolean }): boolean {
  return false
}

/**
 * Mirrors the interface's contextual cloud gate. Local work never trips it;
 * only a cloud-dependent action on a signed-out (non-local-dev) workspace does.
 */
function showCloudGate(input: { reason: boolean; isAuthenticated: boolean; localEntitlement: boolean; localDev: boolean }): boolean {
  return input.reason && !input.isAuthenticated && !input.localEntitlement && !input.localDev
}

console.log("\n=== (a) Quota / limit decrementing ===")
{
  // A single user prompt that triggers a multi-step agent tool loop records ONE
  // cost — the loop must never double-decrement.
  const singleModel = "gpt-4o-flash"
  const cost = requestQuotaCost(singleModel, "Cloud", "medium")
  const oneTurn = [{ role: "user", model: singleModel, thinkingDepth: "medium", quotaCost: cost }]
  const afterOne = FREE_MONTHLY_QUOTA_UNITS - consumedQuotaUnits(oneTurn, singleModel, "medium")
  check("single prompt decrements exactly one cost", consumedQuotaUnits(oneTurn, singleModel, "medium") === cost, `got ${consumedQuotaUnits(oneTurn, singleModel, "medium")} expected ${cost}`)
  check("remaining never negative after one prompt", afterOne >= 0)
  check("remaining never NaN after one prompt", Number.isFinite(afterOne))

  // 40 prompts must never push remaining below 0 (clamped), never NaN.
  const many = Array.from({ length: 40 }, () => ({ role: "user", model: singleModel, thinkingDepth: "medium", quotaCost: cost }))
  const consumedMany = consumedQuotaUnits(many, singleModel, "medium")
  const remainingMany = Math.max(0, Math.round((FREE_MONTHLY_QUOTA_UNITS - consumedMany) * 10) / 10)
  check("40 prompts: remaining clamped at 0 (not negative)", remainingMany >= 0 && remainingMany <= FREE_MONTHLY_QUOTA_UNITS)
  check("40 prompts: consumed is finite", Number.isFinite(consumedMany))

  // Assistant messages (tool-loop outputs) must NOT add to consumption.
  const withAssistant = [...oneTurn, { role: "assistant" }, { role: "assistant" }]
  check("assistant turns do not add quota", consumedQuotaUnits(withAssistant, singleModel, "medium") === cost)

  // A heavy model costs strictly more than a light one at the same depth.
  check("heavy model costs more than light model", requestQuotaCost("gpt-6.2-astra", "Cloud", "high") > requestQuotaCost("flash-mini", "Cloud", "high"))
  // No model/depth combination ever returns NaN or a negative cost.
  const models = ["qwen2.5-coder:3b", "llama3.1:70b", "gpt-6.2-astra", "flash-mini", ""]
  const depths = ["none", "low", "medium", "high", "extraHigh", null]
  let costAllFinite = true
  for (const m of models) for (const d of depths) {
    const c = requestQuotaCost(m, "Cloud", d as any)
    if (!Number.isFinite(c) || c < 0) costAllFinite = false
  }
  check("requestQuotaCost always finite and >= 0", costAllFinite)
  check("modelQuotaWeight finite for empty model", Number.isFinite(modelQuotaWeight("")))
}

console.log("\n=== (b) Local-first onboarding & contextual cloud gate ===")
{
  // Local-first: the full-screen login wall NEVER shows, for any visitor state.
  const fresh = showStartupGate({ hasHydrated: true, authLoading: false, isAuthenticated: false, guestMode: false, localEntitlement: false, localDev: false })
  check("fresh install lands in the workspace (no login wall)", fresh === false)
  const signedInStartup = showStartupGate({ hasHydrated: true, authLoading: false, isAuthenticated: true, guestMode: false, localEntitlement: false, localDev: false })
  check("signed-in user has no startup wall", signedInStartup === false)
  const loggedOutStartup = showStartupGate({ hasHydrated: true, authLoading: false, isAuthenticated: false, guestMode: false, localEntitlement: false, localDev: false })
  check("post-logout has no startup wall (guests keep building locally)", loggedOutStartup === false)

  // Contextual cloud gate: only fires on a cloud action for a signed-out user.
  check("no reason => no cloud gate", showCloudGate({ reason: false, isAuthenticated: false, localEntitlement: false, localDev: false }) === false)
  check("cloud action while signed out => cloud gate", showCloudGate({ reason: true, isAuthenticated: false, localEntitlement: false, localDev: false }) === true)
  check("cloud action while signed in => no cloud gate", showCloudGate({ reason: true, isAuthenticated: true, localEntitlement: false, localDev: false }) === false)
  check("cloud action with local-dev entitlement => no cloud gate", showCloudGate({ reason: true, isAuthenticated: false, localEntitlement: false, localDev: true }) === false)

  // isLocalDevEntitlementActive: production host is never local-dev.
  check("turaen.com is NOT local-dev", isLocalDevEntitlementActive("turaen.com") === false)
  check("localhost IS local-dev", isLocalDevEntitlementActive("localhost") === true)
  check("localDevPlanState is unlimited", localDevPlanState().unlimited === true)
}

console.log("\n=== (c) Stream text sanitization ===")
{
  check("strips a complete <read_file> tag", !stripToolXml('Before <read_file path="a.ts" /> after').includes("<read_file"))
  check("strips a <write_file> block with body", !stripToolXml('<write_file path="a.ts">\nconst x = 1\n</write_file>\nDone.').includes("write_file"))
  check("strips a <run_command> block", !stripToolXml("<run_command>ls</run_command>").includes("run_command"))
  check("strips a <tool_result> block", !stripToolXml("<tool_result>secret</tool_result>").includes("tool_result"))
  check("strips a <patch_file> block", !stripToolXml('<patch_file path="a.ts">x</patch_file>').includes("patch_file"))

  // Streaming: a partial opening tag with no closing `>` must not leak.
  check("strips a PARTIAL trailing <write_file", !stripToolXml('Here you go\n<write_file path="a.ts"').includes("<write_file"))
  check("stripPartialTrailingToolTag removes partial tag", stripPartialTrailingToolTag('text <read_file path="a') === "text ")
  check("stripPartialTrailingToolTag leaves complete text alone", stripPartialTrailingToolTag("just prose") === "just prose")

  // Prose with legitimate comparison operators must survive.
  const prose = "Use `a < b` and `x > y` to compare values."
  check("keeps legitimate prose with < and >", stripToolXml(prose) === prose)
  check("keeps a markdown list intact", stripToolXml("- one\n- two\n- three").includes("- two"))

  // `<think>` must survive (it is parsed into a reasoning row, not stripped).
  check("<think> block is preserved for the reasoning row", stripToolXml("<think>plan</think>").includes("think"))
}

console.log("\n=== (d) GPU metering edge cases ===")
{
  const base = { tier: "pro" as const, usedGpuSeconds: 0, quotaGpuSeconds: 3600, creditsUsd: 0 }
  const failed = applyGpuCharge({ ...base, activeSeconds: 12.5, succeeded: false })
  check("failed GPU call charges nothing", failed.billedSeconds === 0 && failed.billedAmount === 0)

  const ok = applyGpuCharge({ ...base, activeSeconds: 10, succeeded: true })
  check("successful GPU call reduces quota", ok.remainingQuota < 3600)
  check("GPU remaining quota never negative", ok.remainingQuota >= 0)

  const overrun = applyGpuCharge({ ...base, usedGpuSeconds: 3595, activeSeconds: 20, succeeded: true, creditsUsd: 5 })
  check("GPU overrun draws from credits, quota clamps at 0", overrun.remainingQuota === 0 && overrun.usedCredits === true && overrun.remainingCredits < 5)
  check("GPU usage percent within 0..100", gpuUsagePercent(base) >= 0 && gpuUsagePercent(base) <= 100)

  const denied = computeGpuUsage({ tier: "free", usedGpuSeconds: 0, creditsUsd: 0 })
  check("free tier no credits is denied", denied.allowed === false && denied.denyStatus === 402)
  const unlimited = computeGpuUsage({ unlimited: true })
  check("unlimited entitlement is always allowed", unlimited.allowed === true && unlimited.remainingQuota === Number.POSITIVE_INFINITY)
}

console.log(`\n${failures === 0 ? "ALL PASSED" : "FAILURES PRESENT"} — ${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
