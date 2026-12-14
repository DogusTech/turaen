"use client"

import { useEffect, useState } from "react"
import { EmailAuthProvider, GoogleAuthProvider, linkWithCredential, linkWithPopup } from "firebase/auth"
import { auth } from "@/lib/firebase"
import { LocalModelsSettings } from "@/components/settings/local-models-settings"
import { getStoredSkills, saveStoredSkills, type AgentSkill } from "./skills-modal"
import { Check, Copy } from "lucide-react"
import { AgentBridge } from "@/app/utils/agent-bridge"
import { TuraenLogo } from "@/components/brand/turaen-logo"
import { type PlanState, hasUnlimitedQuota, isPro, planDisplayName } from "@/lib/plan-entitlements"
import { startStripeCheckout } from "@/lib/stripe-billing"
import { PREFERRED_BROWSER_OPTIONS, readPreferredBrowser, savePreferredBrowser, type PreferredBrowser } from "@/lib/external-browser"
import { readStorage, writeStorage } from "@/lib/storage-keys"

import { GPU_PRIVACY_BADGE } from "@/lib/gpu-metering"
import { version } from "../../package.json"
import type { ModelChoice } from "./provider-model-picker"
import { WorkspaceSettingsPanel } from "./workspace-settings-panel"

type SettingsTab = "general" | "appearance" | "voice" | "models" | "provider-account" | "provider-gpu" | "skills" | "provider-local" | "provider-byok" | "agent" | "terminal" | "keybindings" | "about"
type SettingsModalProps = {
  isOpen: boolean
  onClose: () => void
  initialTab?: string
  userEmail?: string | null
  onUseModel?: (modelName: string) => void
  modelChoices?: readonly ModelChoice[]
  plan?: PlanState
  onPlanChange?: (next: PlanState) => void
  /** True when a real (non-guest) user is signed in. */
  isAuthenticated?: boolean
  /** Signs the user out and returns to the Get Started gate. */
  onLogout?: () => void | Promise<void>
}

const NAV: Array<{ id: SettingsTab; label: string }> = [
  { id: "general", label: "Workspace" },
  { id: "appearance", label: "Appearance" },
  { id: "voice", label: "Voice" },
  { id: "agent", label: "Agent & Autonomy" },
  { id: "terminal", label: "Terminal & Shell" },
  { id: "models", label: "Models" },
  { id: "provider-gpu", label: "Billing & Cloud GPU" },
  { id: "skills", label: "Skills (Customizations)" },
  { id: "provider-local", label: "Local Models" },
  { id: "provider-account", label: "Account & Billing" },
  { id: "provider-byok", label: "BYOK (Cloud APIs)" },
  { id: "keybindings", label: "Keybindings" },
  { id: "about", label: "About" },
]

function resolveTab(tab: string): SettingsTab {
  if (tab === "local-models") return "provider-local"
  if (tab === "account") return "provider-account"
  if (tab === "skills" || tab === "customizations") return "skills"
  if (tab === "permissions") return "agent"
  return NAV.some((item) => item.id === tab) ? (tab as SettingsTab) : "general"
}

export function SettingsModal({ isOpen, onClose, initialTab = "general", userEmail, onUseModel, modelChoices = [], plan = { tier: "free", devPreview: false }, isAuthenticated = false, onLogout }: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(resolveTab(initialTab))
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [accountMessage, setAccountMessage] = useState("")
  const [accountBusy, setAccountBusy] = useState(false)
  const [skillsList, setSkillsList] = useState<AgentSkill[]>([])
  const [copiedSkillId, setCopiedSkillId] = useState<string | null>(null)
  const [copyError, setCopyError] = useState("")
  const [githubToken, setGithubToken] = useState("")
  const [githubAuth, setGithubAuth] = useState<{ configured?: boolean; authenticated?: boolean; account?: string; source?: string } | null>(null)
  const [githubMessage, setGithubMessage] = useState("")
  const [githubBusy, setGithubBusy] = useState(false)
  const [billingBusy, setBillingBusy] = useState(false)
  const [billingError, setBillingError] = useState("")
  /** Cloud GPU billing snapshot loaded from `/api/gpu/invoice`. */
  const [gpuBilling, setGpuBilling] = useState<{
    configured: boolean
    locked: boolean
    amountDueUsd: number
    dueDate: string | null
    dueInvoiceId: string | null
    usagePercent: number
    remainingQuota: number | null
    remainingCredits: number
    servedModel: string | null
    gpuType: string | null
    draftAmountUsd: number
  } | null>(null)
  const [gpuPaying, setGpuPaying] = useState(false)
  const [gpuNotice, setGpuNotice] = useState("")
  const [gpuLoadError, setGpuLoadError] = useState("")
  /** Preferred external browser used for Log In / Sign Up hand-off (default: Edge). */
  const [preferredBrowser, setPreferredBrowser] = useState<PreferredBrowser>("edge")

  useEffect(() => {
    if (isOpen) {
      setActiveTab(resolveTab(initialTab))
      setSkillsList(getStoredSkills())
      setPreferredBrowser(readPreferredBrowser())
      void AgentBridge.getGitHubAuth().then((result) => {
        if (result?.success) setGithubAuth(result)
      }).catch(() => setGithubAuth(null))
    }
  }, [initialTab, isOpen])

  /** Reads the Cloud GPU billing snapshot (quota, invoice, lock, provenance). */
  const loadGpuBilling = async () => {
    setGpuLoadError("")
    try {
      const [invoiceRes, capsRes] = await Promise.all([
        fetch("/api/gpu/invoice", { cache: "no-store" }),
        fetch("/api/gpu/capabilities", { cache: "no-store" }),
      ])
      if (!invoiceRes.ok || !capsRes.ok) throw new Error("Could not load Cloud GPU billing.")
      const invoice = await invoiceRes.json()
      const caps = await capsRes.json()
      setGpuBilling({
        configured: Boolean(invoice.configured ?? caps.available),
        locked: Boolean(invoice.locked),
        amountDueUsd: Number(invoice.amountDueUsd) || 0,
        dueDate: typeof invoice.dueDate === "string" ? invoice.dueDate : null,
        dueInvoiceId: invoice.dueInvoice?.invoiceId ?? null,
        usagePercent: Number(invoice.usagePercent) || 0,
        remainingQuota: typeof invoice.remainingQuota === "number" ? invoice.remainingQuota : null,
        remainingCredits: Number(invoice.remainingCredits) || 0,
        servedModel: typeof caps.model?.servedModel === "string" ? caps.model.servedModel : null,
        gpuType: typeof caps.gpu?.type === "string" ? caps.gpu.type : null,
        draftAmountUsd: Number(invoice.draftAmountUsd) || 0,
      })
    } catch {
      setGpuBilling(null)
      setGpuLoadError("Cloud GPU billing is unavailable. Refresh to try again.")
    }
  }

  useEffect(() => {
    if (isOpen && activeTab === "provider-gpu") void loadGpuBilling()
  }, [isOpen, activeTab])

  /** Settles the outstanding Cloud GPU invoice and clears the billing lock. */
  const payGpuInvoice = async () => {
    if (gpuPaying) return
    setGpuPaying(true); setGpuNotice("")
    try {
      const response = await fetch("/api/gpu/invoice/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(gpuBilling?.dueInvoiceId ? { invoiceId: gpuBilling.dueInvoiceId } : {}),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || `Invoice payment failed (HTTP ${response.status}).`)
      setGpuNotice(String(data.message || "Invoice paid. Cloud GPU re-enabled."))
      await loadGpuBilling()
    } catch (error) {
      setGpuNotice(error instanceof Error ? error.message : "Invoice payment failed.")
    } finally { setGpuPaying(false) }
  }

  const handleToggleSkill = (id: string) => {
    setSkillsList((prev) => {
      const next = prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s))
      saveStoredSkills(next)
      return next
    })
  }

  const handleCopySkill = async (skill: AgentSkill) => {
    setCopyError("")
    try {
      await navigator.clipboard.writeText(`# Skill: ${skill.name}\n${skill.description}\n\nExecution:\n${skill.definition}`)
      setCopiedSkillId(skill.id)
      setTimeout(() => setCopiedSkillId(null), 1800)
    } catch { setCopyError("Could not copy the skill. Check clipboard permission.") }
  }

  if (!isOpen) return null

  const currentUser = auth.currentUser
  const isGuest = currentUser?.isAnonymous ?? !userEmail

  const linkGoogle = async () => {
    if (!auth.currentUser) return
    setAccountBusy(true)
    setAccountMessage("")
    try {
      await linkWithPopup(auth.currentUser, new GoogleAuthProvider())
      setAccountMessage("Google account linked.")
    } catch (error) {
      setAccountMessage(error instanceof Error ? error.message : "Could not link Google account.")
    } finally { setAccountBusy(false) }
  }

  const linkEmail = async () => {
    if (!auth.currentUser) return
    setAccountBusy(true)
    setAccountMessage("")
    try {
      if (!email.trim() || password.length < 6) throw new Error("Enter a valid email and a password with at least 6 characters.")
      await linkWithCredential(auth.currentUser, EmailAuthProvider.credential(email.trim(), password))
      setAccountMessage("Email account linked.")
      setPassword("")
    } catch (error) {
      setAccountMessage(error instanceof Error ? error.message : "Could not link email account.")
    } finally { setAccountBusy(false) }
  }

  const saveGithubPat = async (token = githubToken) => {
    setGithubBusy(true)
    setGithubMessage("")
    try {
      const result = await AgentBridge.setGitHubToken(token)
      if (!result?.success) throw new Error(result?.error || "Could not update GitHub PAT.")
      setGithubToken("")
      setGithubMessage(token.trim() ? "GitHub PAT saved on this device." : "GitHub PAT removed.")
      const status = await AgentBridge.getGitHubAuth()
      setGithubAuth(status?.success ? status : null)
    } catch (error) {
      setGithubMessage(error instanceof Error ? error.message : "Could not update GitHub PAT.")
    } finally { setGithubBusy(false) }
  }

  const openStripeCheckout = async () => {
    if (hasUnlimitedQuota(plan)) return
    setBillingBusy(true); setBillingError("")
    try { await startStripeCheckout("pro") } catch (error) { setBillingError(error instanceof Error ? error.message : "Could not start checkout."); setBillingBusy(false) }
  }

  return (
    <div data-research-lab className="turaen-modal-overlay fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6">
      <section role="dialog" aria-modal="true" aria-labelledby="settings-title" className="turaen-settings-dialog flex h-[min(800px,92vh)] w-full max-w-6xl min-w-0 overflow-hidden text-[#111827] shadow-[0_24px_60px_rgba(15,23,42,0.16)]">
        <aside className="turaen-settings-rail flex w-52 shrink-0 flex-col p-3 sm:w-64 sm:p-5">
          <div className="mb-5 flex items-center gap-2 px-2">
            <TuraenLogo className="h-5 w-5 text-[#111827]" />
            <h2 id="settings-title" className="headline-md text-base font-semibold tracking-tight">Settings</h2>
          </div>
          <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto" aria-label="Settings sections">
            {NAV.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                data-active={activeTab === item.id}
                aria-current={activeTab === item.id ? "page" : undefined}
                className={`turaen-settings-nav-item w-full rounded-full px-3 py-2 text-left text-sm ${activeTab === item.id ? "font-medium text-[#111827]" : "text-[#6b7280]"}`}
              >
                {item.label}
              </button>
            ))}
          </nav>
          {/* Bottom user profile card. */}
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-[#e5e7eb] bg-white p-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#111827] text-[11px] font-semibold text-white">
              {(userEmail || currentUser?.email || "G").slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-[#111827]">{currentUser?.email || userEmail || "Guest session"}</p>
              <p className="text-[10px] text-[#9ca3af]">{isPro(plan) ? "Pro plan" : "Free plan"}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="turaen-hover-pill mt-2 rounded-full border border-[#e5e7eb] bg-white px-3 py-2 text-sm text-[#6b7280] transition-colors hover:text-[#111827]">Close settings</button>
        </aside>

        <main className="relative min-w-0 flex-1 overflow-y-auto bg-[#ffffff] p-5 sm:p-8">
          {activeTab === "provider-local" && <LocalModelsSettings onUseModel={onUseModel} />}

          {(activeTab === "appearance" || activeTab === "voice" || activeTab === "agent" || activeTab === "models" || activeTab === "terminal") &&
            <WorkspaceSettingsPanel tab={activeTab} modelChoices={modelChoices} plan={plan} manageModels={() => setActiveTab("provider-local")} openBilling={() => setActiveTab("provider-account")} />}
          {activeTab === "provider-gpu" && (
            <section className="max-w-xl space-y-5">
              <header>
                <h3 className="text-2xl font-semibold tracking-tight text-[#111827]">Billing &amp; Cloud GPU</h3>
                <p className="mt-2 text-sm text-[#6b7280]">Your self-hosted GPU runs on your own rented capacity. Only the active compute window is billed (2× Pay-As-You-Go).</p>
              </header>
              {gpuLoadError && <p role="alert" className="text-sm">{gpuLoadError}</p>}
              {!gpuLoadError && !gpuBilling && <p role="status" className="text-sm">Loading billing…</p>}
              {gpuBilling && <div className="turaen-settings-card p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9ca3af]">Runs on</p>
                    <p className="mt-2 truncate text-sm font-medium text-[#111827]">{gpuBilling?.servedModel ?? "self-hosted model"}</p>
                    <p className="mt-1 text-xs text-[#6b7280]">{gpuBilling?.gpuType ?? "on-demand GPU"} · {GPU_PRIVACY_BADGE}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${gpuBilling?.locked ? "bg-[#fdf5f5] text-[#a12626]" : gpuBilling?.configured ? "bg-[#f1f3f5] text-[#111827]" : "bg-[#f8f9fa] text-[#9ca3af]"}`}>
                    {gpuBilling?.locked ? "PAUSED" : gpuBilling?.configured ? "READY" : "NOT CONFIGURED"}
                  </span>
                </div>
                <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-[#e5e7eb]">
                  <span className="block h-full rounded-full bg-[#111827]" style={{ width: `${Math.min(100, Math.max(0, gpuBilling?.usagePercent ?? 0))}%` }} />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] tabular-nums text-[#6b7280]">
                  <span>Pro quota</span>
                  <span>
                    {gpuBilling?.remainingQuota === null || gpuBilling?.remainingQuota === undefined
                      ? "unlimited"
                      : `${Math.max(0, Math.round(gpuBilling.remainingQuota))}s left`}
                    {gpuBilling && gpuBilling.remainingCredits > 0 ? ` · PAYG $${gpuBilling.remainingCredits.toFixed(2)}` : ""}
                  </span>
                </div>
              </div>}
              {gpuBilling?.dueInvoiceId && (
                <div className={`turaen-settings-card p-4 ${gpuBilling.locked ? "border-[#f0c9c9] bg-[#fdf5f5]" : ""}`}>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9ca3af]">Outstanding invoice</p>
                  <p className="mt-2 text-sm font-medium text-[#111827]">{gpuBilling.dueInvoiceId}</p>
                  <p className="mt-1 text-xs text-[#6b7280] tabular-nums">
                    ${gpuBilling.amountDueUsd.toFixed(2)}
                    {gpuBilling.dueDate ? ` · due ${new Date(gpuBilling.dueDate).toLocaleDateString()}` : ""}
                  </p>
                  <button type="button" onClick={() => void payGpuInvoice()} disabled={gpuPaying} className="turaen-action-pill mt-3 h-9 rounded-full px-5 text-xs font-medium disabled:opacity-50">
                    {gpuPaying ? "Paying…" : "Pay Invoice"}
                  </button>
                </div>
              )}
              {!gpuBilling?.dueInvoiceId && gpuBilling && gpuBilling.draftAmountUsd > 0 && (
                <div className="turaen-settings-card p-4">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9ca3af]">Accrued this period</p>
                  <p className="mt-2 text-sm font-medium text-[#111827] tabular-nums">${gpuBilling.draftAmountUsd.toFixed(2)} · draft</p>
                </div>
              )}
              {gpuNotice && <p role="status" className="text-xs text-[#6b7280]">{gpuNotice}</p>}
              <button type="button" onClick={() => void loadGpuBilling()} className="turaen-hover-pill rounded-full border border-[#e5e7eb] bg-white px-4 py-2 text-xs font-medium text-[#111827]">Refresh billing</button>
            </section>
          )}
          {activeTab === "skills" && (
            <section className="max-w-2xl space-y-6">
              <header>
                <div className="flex items-center gap-2">
                  <h3 className="text-2xl font-semibold tracking-tight">Local Skills</h3>
                </div>
                <p className="mt-2 text-sm text-[#6b7280]">
                  Enable skills or copy their instructions.
                </p>
              </header>

              <div className="space-y-3">
                {copyError && <p role="alert" className="text-xs">{copyError}</p>}
                {skillsList.map((skill) => (
                  <div key={skill.id} className="rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] p-4 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold">{skill.name}</span>
                        <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px]">{skill.badge}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button type="button" aria-label={`Copy ${skill.name}`} onClick={() => void handleCopySkill(skill)} className="grid h-7 w-7 place-items-center rounded-full border border-[#e5e7eb] hover:bg-black/5 text-xs">
                          {copiedSkillId === skill.id ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                        <input type="checkbox" aria-label={`Enable ${skill.name}`} checked={skill.enabled} onChange={() => handleToggleSkill(skill.id)} className="h-4 w-4 rounded accent-black cursor-pointer" />
                      </div>
                    </div>
                    <p className="text-xs text-[#6b7280]">{skill.description}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {activeTab === "provider-account" && <section className="max-w-xl space-y-5">
            <header><h3 className="text-2xl font-semibold tracking-tight">Account & Billing</h3><p className="mt-2 text-sm text-[#6b7280]">Manage your workspace identity, plan, and Stripe-ready Pro access.</p></header>
            <div className="rounded-[20px] border border-[#e5e7eb] bg-[#f8f9fa] p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#777]">Current plan</p>
                  <p className="mt-2 text-lg font-semibold">{isPro(plan) ? `Turaen ${planDisplayName(plan)}` : "Turaen Free"}</p>
                  <p className="mt-1 text-xs text-[#777]">
                    {plan.localEntitlement
                      ? "Local development entitlement — unlimited usage on this machine."
                      : isPro(plan)
                        ? "Full local and autonomous engineering access."
                        : "Lightweight local models and focused workspace limits."}
                  </p>
                </div>
                <span className="rounded-full bg-black px-2.5 py-1 text-[10px] font-semibold text-white">{isPro(plan) ? "PRO" : "FREE"}</span>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={() => void openStripeCheckout()} disabled={billingBusy || isPro(plan)} className="inline-flex h-9 items-center rounded-full bg-zinc-900 px-4 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
                  {plan.localEntitlement ? "Pro active locally" : isPro(plan) ? "Pro active" : billingBusy ? "Opening checkout…" : "See plans"}
                </button>
              </div>
              {billingError && <p role="alert" className="mt-2 text-xs text-red-600">{billingError}</p>}
              <p className="mt-3 text-[11px] text-[#888]">
                {plan.localEntitlement
                  ? "Localhost development sessions unlock the highest tier with unlimited prompts, files, and Night Shift tasks. Stripe checkout is bypassed only while running locally in development."
                  : "Paid subscriptions are confirmed through Stripe."}
              </p>
            </div>
            <div className="rounded-[20px] border border-[#e5e7eb] p-4"><p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6b7280]">Current account</p><p className="mt-2 text-sm font-medium">{userEmail || currentUser?.email || (isGuest ? "Guest session" : "Signed in")}</p><p className="mt-1 text-xs text-[#6b7280]">{isGuest ? "Your guest session stays available on this device." : "Account linked to Turaen."}</p>
              {isAuthenticated && onLogout ? (
                <button
                  type="button"
                  onClick={() => void onLogout()}
                  className="mt-3 inline-flex h-9 items-center rounded-full border border-[#e5e7eb] px-4 text-xs font-medium text-[#b91c1c] transition-colors hover:bg-red-50"
                >
                  Log out
                </button>
              ) : null}
            </div>
            {isGuest && <div className="space-y-3">
              <button type="button" onClick={() => void linkGoogle()} disabled={accountBusy || !currentUser} className="h-[36px] px-5 rounded-[40px] border border-[#e5e7eb] text-sm hover:bg-[#f8f9fa] disabled:opacity-50">Link Google account</button>
              <div className="flex min-w-0 flex-wrap gap-2">
                <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Email address" className="min-w-40 flex-1 h-[36px] rounded-full border border-[#e5e7eb] bg-transparent px-4 text-sm outline-none focus:border-black" />
                <input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Password" className="min-w-36 flex-1 h-[36px] rounded-full border border-[#e5e7eb] bg-transparent px-4 text-sm outline-none focus:border-black" />
                <button type="button" onClick={() => void linkEmail()} disabled={accountBusy || !currentUser} className="h-[36px] px-5 rounded-[40px] border border-[#e5e7eb] text-sm hover:bg-[#f8f9fa] disabled:opacity-50">Link email</button>
              </div>
            </div>}
            {accountMessage && <p role="status" className="break-words text-xs text-[#6b7280]">{accountMessage}</p>}
            <div className="rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] p-4">
              <div className="flex items-start justify-between gap-4"><div><p className="text-sm font-semibold">GitHub integration</p><p className="mt-1 text-xs text-[#6b7280]">{githubAuth?.authenticated ? `Connected${githubAuth.account ? ` as ${githubAuth.account}` : ""} via ${githubAuth.source || "GitHub"}.` : "Connect GitHub to let the agent push branches and open Pull Requests."}</p></div><span className={`rounded-full px-2 py-1 text-[10px] font-medium ${githubAuth?.authenticated ? "bg-emerald-500/10 text-emerald-600" : "bg-black/5 text-[#777]"}`}>{githubAuth?.authenticated ? "Connected" : "Not connected"}</span></div>
              <label className="mt-4 block text-xs font-medium">GitHub Personal Access Token (PAT)<input type="password" autoComplete="new-password" value={githubToken} onChange={(event) => setGithubToken(event.target.value)} placeholder="github_pat_…" className="mt-2 w-full rounded-[14px] border border-[#e5e7eb] bg-white px-3 py-2.5 font-normal outline-none focus:border-black" /></label>
              <div className="mt-3 flex items-center justify-between gap-3"><span className="text-[11px] text-[#777]">Stored with OS encrypted app storage.</span><button type="button" onClick={() => void saveGithubPat()} disabled={githubBusy || !githubToken.trim()} className="h-[32px] rounded-full border border-[#e5e7eb] px-4 text-xs hover:bg-[#f8f9fa] disabled:opacity-50">{githubBusy ? "Saving…" : "Save PAT"}</button></div>
              {githubAuth?.configured && <button type="button" disabled={githubBusy} onClick={() => void saveGithubPat("")} className="mt-3 text-xs text-[#777] underline underline-offset-2">Remove saved PAT</button>}
              {githubMessage && <p role="status" className="mt-2 text-xs text-[#6b7280]">{githubMessage}</p>}
            </div>

            <div className="rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#9ca3af]">Usage</p>
              {hasUnlimitedQuota(plan) ? (
                <>
                  <p className="mt-2 text-sm">Unlimited usage on this local development session.</p>
                  <p className="mt-1 text-xs text-[#9ca3af]">Prompts, attachments, model tiers, and Night Shift scheduling never hit a quota while the app runs on localhost in development.</p>
                </>
              ) : (
                <>
                  <p className="mt-2 text-sm">Local model requests are private to this device.</p>
                  <p className="mt-1 text-xs text-[#9ca3af]">Cloud usage is managed by your linked Turaen account.</p>
                </>
              )}
            </div>
          </section>}

          {activeTab === "provider-byok" && <section className="max-w-2xl space-y-6">
            <header><h3 className="text-2xl font-semibold tracking-tight">Bring your own keys</h3><p className="mt-2 text-sm text-[var(--turaen-ink-muted)]">Keys are saved in this app profile and used when you select the corresponding provider.</p></header>
            {[
              { label: "OpenAI", key: "turaen_openai_api_key" },
              { label: "Anthropic", key: "turaen_anthropic_api_key" },
            ].map((prov) => <label key={prov.key} className="turaen-settings-card block p-4 text-sm font-medium">{prov.label}<input type="password" autoComplete="off" placeholder="API key" defaultValue={readStorage(prov.key) || ""} onChange={(event) => writeStorage(prov.key, event.target.value.trim())} className="mt-2 w-full rounded-lg border border-[var(--turaen-hairline)] bg-transparent px-3 py-2 font-normal" /></label>)}
          </section>}

          {activeTab === "general" && <section className="max-w-2xl space-y-5">
            <WorkspaceSettingsPanel tab="general" />
            <label className="flex items-center justify-between gap-5 rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] px-4 py-3 text-sm">
              <span className="flex flex-col">
                <span>Preferred browser</span>
                <span className="mt-0.5 text-[11px] font-normal text-[#9ca3af]">Where Log In and Sign Up open on the desktop app.</span>
              </span>
              <select
                value={preferredBrowser}
                onChange={(event) => setPreferredBrowser(savePreferredBrowser(event.target.value as PreferredBrowser))}
                className="max-w-[56%] rounded-full border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs text-[#000000] outline-none"
              >
                {PREFERRED_BROWSER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          </section>}

          {activeTab === "keybindings" && <section className="max-w-xl space-y-5"><header><h3 className="text-2xl font-semibold tracking-tight">Keybindings</h3><p className="mt-2 text-sm text-[#6b7280]">Workspace shortcuts.</p></header><div className="rounded-[16px] border border-[#e5e7eb] p-4 text-sm">Enter sends · Shift + Enter inserts a line break</div></section>}

          {activeTab === "about" && <section className="max-w-xl space-y-5"><header><TuraenLogo className="mb-4 h-12 w-12 text-[#0A0A0A]" /><h3 className="text-2xl font-semibold tracking-tight">About Turaen</h3><p className="mt-2 text-sm text-[#6b7280]">A local-first engineering workspace with optional cloud providers.</p></header><p className="text-sm">Version {version}</p><a href="https://turaen.com" target="_blank" rel="noreferrer" className="text-sm underline underline-offset-2">turaen.com</a></section>}
        </main>
      </section>
    </div>
  )
}
