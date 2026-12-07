"use client"

import { useEffect, useState } from "react"
import { EmailAuthProvider, GoogleAuthProvider, linkWithCredential, linkWithPopup } from "firebase/auth"
import { auth } from "@/lib/firebase"
import { LocalModelsSettings } from "@/components/settings/local-models-settings"
import { getStoredSkills, saveStoredSkills, type AgentSkill } from "./skills-modal"
import { Check, Copy } from "lucide-react"
import { AgentBridge } from "@/app/utils/agent-bridge"
import { TuraenLogo } from "@/components/brand/turaen-logo"
import { type PlanState, hasUnlimitedQuota, isPro, planDisplayName, savePlanState } from "@/lib/plan-entitlements"
import { startStripeCheckout } from "@/lib/stripe-billing"
import { setThemePreference, readStoredTheme, type ThemePreference } from "@/lib/theme"
import { PREFERRED_BROWSER_OPTIONS, readPreferredBrowser, savePreferredBrowser, type PreferredBrowser } from "@/lib/external-browser"
import { readStorage, writeStorage } from "@/lib/storage-keys"

/** Maps a stored theme preference to the human label used in the settings UI. */
function storedTheLabel(preference: ThemePreference): string {
  return preference === "dark" ? "Dark" : preference === "light" ? "Light" : "System"
}
import { GPU_MODEL_LABEL, GPU_PRIVACY_BADGE } from "@/lib/gpu-metering"

type SettingsTab = "general" | "appearance" | "models" | "provider-account" | "provider-gpu" | "permissions" | "skills" | "provider-local" | "provider-byok" | "agent" | "terminal" | "keybindings" | "about"
type SettingsModalProps = {
  isOpen: boolean
  onClose: () => void
  initialTab?: string
  userEmail?: string | null
  onUseModel?: (modelName: string) => void
  plan?: PlanState
  onPlanChange?: (next: PlanState) => void
  /** True when a real (non-guest) user is signed in. */
  isAuthenticated?: boolean
  /** Signs the user out and returns to the Get Started gate. */
  onLogout?: () => void | Promise<void>
}

const NAV: Array<{ id: SettingsTab; label: string }> = [
  { id: "general", label: "General" },
  { id: "appearance", label: "Appearance" },
  { id: "models", label: "Models" },
  { id: "provider-gpu", label: "Billing & Cloud GPU" },
  { id: "permissions", label: "Permissions" },
  { id: "skills", label: "Skills (Customizations)" },
  { id: "provider-local", label: "Local Models" },
  { id: "provider-account", label: "Account & Billing" },
  { id: "provider-byok", label: "BYOK (Cloud APIs)" },
  { id: "agent", label: "Agent & Autonomy" },
  { id: "terminal", label: "Terminal & Shell" },
  { id: "keybindings", label: "Keybindings" },
  { id: "about", label: "About" },
]

/** The five primary rail entries shown above the divider. */
const PRIMARY_NAV: Array<{ id: SettingsTab; label: string }> = [
  { id: "general", label: "General" },
  { id: "appearance", label: "Appearance" },
  { id: "models", label: "Models" },
  { id: "provider-gpu", label: "Billing & Cloud GPU" },
  { id: "permissions", label: "Permissions" },
]

function resolveTab(tab: string): SettingsTab {
  if (tab === "local-models") return "provider-local"
  if (tab === "account") return "provider-account"
  if (tab === "skills" || tab === "customizations") return "skills"
  if (tab === "provider-account") return "provider-gpu"
  return NAV.some((item) => item.id === tab) ? (tab as SettingsTab) : "general"
}

export function SettingsModal({ isOpen, onClose, initialTab = "general", userEmail, onUseModel, plan = { tier: "free", devPreview: false }, onPlanChange, isAuthenticated = false, onLogout }: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(resolveTab(initialTab))
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [accountMessage, setAccountMessage] = useState("")
  const [accountBusy, setAccountBusy] = useState(false)
  const [preference, setPreference] = useState<Record<string, string>>({})
  const [keyTest, setKeyTest] = useState<Record<string, string>>({})
  const [skillsList, setSkillsList] = useState<AgentSkill[]>([])
  const [copiedSkillId, setCopiedSkillId] = useState<string | null>(null)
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
  /** Selected workspace layout card (Appearance tab). */
  const [layoutChoice, setLayoutChoice] = useState<"compact" | "comfortable">("comfortable")
  /** Preferred external browser used for Log In / Sign Up hand-off (default: Edge). */
  const [preferredBrowser, setPreferredBrowser] = useState<PreferredBrowser>("edge")

  useEffect(() => {
    if (isOpen) {
      setActiveTab(resolveTab(initialTab))
      setSkillsList(getStoredSkills())
      setPreferredBrowser(readPreferredBrowser())
      void AgentBridge.getGitHubAuth().then((result) => {
        if (result?.success) setGithubAuth(result)
      })
    }
  }, [initialTab, isOpen])

  useEffect(() => {
    if (!isOpen) return
    const keys = ["language", "startup", "typography", "fontScale", "autosave", "approval", "worktree", "systemRules", "shell", "terminalFontSize", "liveStreaming", "cloudSync"]
    const stored = Object.fromEntries(keys.map((key) => [key, readStorage(`turaen_${key}`) || ""]))
    // The theme is owned by the shared controller (canonical `turaen-theme` key).
    const preferenceValue = readStoredTheme()
    setPreference({ ...stored, theme: preferenceValue === "dark" ? "Dark" : preferenceValue === "light" ? "Light" : "System" })
    applyPreference("theme", storedTheLabel(preferenceValue))
    applyPreference("typography", stored.typography || "Turaen Sans")
    applyPreference("fontScale", stored.fontScale || "Default")
  }, [isOpen])

  /** Reads the Cloud GPU billing snapshot (quota, invoice, lock, provenance). */
  const loadGpuBilling = async () => {
    try {
      const [invoiceRes, capsRes] = await Promise.all([
        fetch("/api/gpu/invoice", { cache: "no-store" }),
        fetch("/api/gpu/capabilities", { cache: "no-store" }),
      ])
      const invoice = await invoiceRes.json().catch(() => ({}))
      const caps = await capsRes.json().catch(() => ({}))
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
    } catch { /* Best-effort: the GPU panel falls back to defaults. */ }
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

  const applyPreference = (key: string, value: string) => {
    if (key === "theme") {
      // Normalize the UI label ("System"/"Light"/"Dark") to the canonical theme
      // preference and apply it through the shared theme controller so the whole
      // app (shell, sidebar, composer, settings, auth gate) flips together.
      const preference: ThemePreference = value === "Dark" ? "dark" : value === "Light" ? "light" : "system"
      const resolved = setThemePreference(preference)
      const isDark = resolved === "dark"

      // Keep the legacy body class in sync for older stylesheets.
      document.body.classList.toggle("dark", isDark)
      document.body.classList.toggle("light", !isDark)

      const bridge = (window as Window & { electronAPI?: { invoke: (name: string, ...args: any[]) => Promise<unknown> } }).electronAPI
      if (bridge) {
        void bridge.invoke("theme:set", isDark ? "dark" : "light").catch(() => undefined)
      }
    }
    if (key === "typography") {
      // Turaen Sans is the sole custom UI/display font; the "Interface font"
      // selector is kept as a single-option (Turaen Sans) control. Always set
      // the clean Turaen family so `--font-sans` resolves without any stale
      // Satoshi / Google Sans / Inter fallbacks left over from earlier sessions.
      document.documentElement.style.setProperty("--font-sans", "'Turaen Sans'")
    }
    if (key === "fontScale") {
      document.documentElement.style.setProperty("--ideaai-font-scale", value === "Compact" ? "0.94" : value === "Comfortable" ? "1.06" : "1")
    }
  }

  const savePreference = (key: string, value: string) => {
    setPreference((current) => ({ ...current, [key]: value }))
    // The theme is persisted by the shared controller's canonical key; other
    // preferences write to their canonical `turaen_*` key (legacy alias cleared).
    if (key !== "theme") writeStorage(`turaen_${key}`, value)
    applyPreference(key, value)
  }

  const handleToggleSkill = (id: string) => {
    setSkillsList((prev) => {
      const next = prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s))
      saveStoredSkills(next)
      return next
    })
  }

  const handleCopySkill = (skill: AgentSkill) => {
    navigator.clipboard.writeText(`# Skill: ${skill.name}\n${skill.description}\n\nExecution:\n${skill.definition}`)
    setCopiedSkillId(skill.id)
    setTimeout(() => setCopiedSkillId(null), 1800)
  }

  const testProviderKey = async (label: string, storageKey: string, url: string, makeHeaders: (key: string) => Record<string, string>, queryKey = false) => {
    const key = readStorage(storageKey)?.trim()
    if (!key) { setKeyTest((current) => ({ ...current, [label]: "Add an API key first" })); return }
    setKeyTest((current) => ({ ...current, [label]: "Checking…" }))
    try {
      const response = await fetch(queryKey ? `${url}${encodeURIComponent(key)}` : url, { headers: makeHeaders(key) })
      setKeyTest((current) => ({ ...current, [label]: response.ok ? "Connected" : `Provider returned ${response.status}` }))
    } catch { setKeyTest((current) => ({ ...current, [label]: "Could not reach provider" })) }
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

  const saveGithubPat = async () => {
    setGithubBusy(true)
    setGithubMessage("")
    const result = await AgentBridge.setGitHubToken(githubToken)
    setGithubBusy(false)
    if (result?.success) {
      setGithubToken("")
      setGithubMessage(githubToken.trim() ? "GitHub PAT encrypted and saved on this device." : "GitHub PAT removed.")
      setGithubAuth((current) => ({ ...current, configured: Boolean(githubToken.trim()), authenticated: Boolean(githubToken.trim()), source: githubToken.trim() ? "pat" : "none" }))
    } else setGithubMessage(result?.error || "Could not save GitHub PAT.")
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
            {PRIMARY_NAV.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                data-active={activeTab === item.id}
                className={`turaen-settings-nav-item w-full rounded-full px-3 py-2 text-left text-sm ${activeTab === item.id ? "font-medium text-[#111827]" : "text-[#6b7280]"}`}
              >
                {item.label}
              </button>
            ))}
            <div className="my-3 border-t border-[#e5e7eb]" />
            {NAV.slice(5).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                data-active={activeTab === item.id}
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

          {activeTab === "appearance" && (
            <section className="max-w-2xl space-y-6">
              <header>
                <h3 className="text-2xl font-semibold tracking-tight text-[#111827]">Appearance</h3>
                <p className="mt-2 text-sm text-[#6b7280]">Pick a workspace layout and typography scale. Turaen is a crisp light-mode interface.</p>
              </header>
              {/* Selectable layout cards: clean rectangular surfaces (rounded-lg,
                  comfortable padding, crisp hairline border, clear active ring). */}
              <div className="grid grid-cols-2 gap-3">
                {(["comfortable", "compact"] as const).map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    onClick={() => { setLayoutChoice(choice); savePreference("fontScale", choice === "compact" ? "Compact" : "Comfortable") }}
                    data-selected={layoutChoice === choice}
                    aria-pressed={layoutChoice === choice}
                    className={`turaen-layout-card flex flex-col gap-3 rounded-lg p-4 text-left ${layoutChoice === choice ? "ring-1 ring-[var(--turaen-action)]" : ""}`}
                  >
                    <div className="flex h-16 w-full items-end gap-1.5 rounded-md border border-[var(--turaen-hairline)] bg-[var(--turaen-surface-muted)] p-2">
                      <span className="h-3 w-3 rounded-full bg-[var(--turaen-hairline)]" />
                      <span className={`rounded bg-[var(--turaen-action)] ${choice === "compact" ? "h-3 w-16" : "h-4 w-24"}`} />
                      <span className={`rounded bg-[var(--turaen-hairline)] ${choice === "compact" ? "h-3 w-8" : "h-4 w-12"}`} />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium capitalize text-[var(--turaen-ink)]">{choice}</p>
                      {layoutChoice === choice && (
                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--turaen-action)] text-[var(--turaen-action-ink)]">
                          <Check size={11} strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] leading-4 text-[var(--turaen-ink-muted)]">{choice === "compact" ? "Denser rows, tighter spacing" : "Generous whitespace, larger rhythm"}</p>
                  </button>
                ))}
              </div>
              <label className="turaen-settings-card flex items-center justify-between px-4 py-3 text-sm">
                Interface font
                <select value={preference.typography || "Turaen Sans"} onChange={(event) => savePreference("typography", event.target.value)} className="max-w-[56%] rounded-full border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs text-[#111827] outline-none">
                  {["Turaen Sans"].map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              <div className="turaen-settings-card flex items-center justify-between px-4 py-3 text-sm">
                Dark mode
                <button
                  type="button"
                  role="switch"
                  aria-checked={preference.theme === "Dark"}
                  data-on={preference.theme === "Dark"}
                  onClick={() => savePreference("theme", preference.theme === "Dark" ? "Light" : "Dark")}
                  className="turaen-toggle-pill"
                >
                  <span />
                </button>
              </div>
            </section>
          )}

          {activeTab === "models" && (
            <section className="max-w-2xl space-y-6">
              <header>
                <h3 className="text-2xl font-semibold tracking-tight text-[#111827]">Models</h3>
                <p className="mt-2 text-sm text-[#6b7280]">Every model Turaen can route to. Local models stay on this device; cloud options are opt-in.</p>
              </header>
              <div className="space-y-3">
                {[
                  { name: "DeepSeek-V4.1-Flash", detail: "1M context · Azure AI Foundry (Turaen-EU)", tag: "Cloud" },
                  { name: GPU_MODEL_LABEL, detail: "32B · self-hosted GPU · scale-to-zero", tag: "Cloud GPU" },
                  { name: "qwen2.5-coder:3b", detail: "Installed locally via Ollama", tag: "Local" },
                ].map((model) => (
                  <div key={model.name} className="turaen-settings-card flex items-center justify-between p-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#111827]">{model.name}</p>
                      <p className="mt-0.5 text-xs text-[#6b7280]">{model.detail}</p>
                    </div>
                    <span className="shrink-0 rounded-full border border-[#e5e7eb] bg-[#f1f3f5] px-2.5 py-1 text-[10px] font-medium text-[#6b7280]">{model.tag}</span>
                  </div>
                ))}
              </div>
              <button type="button" onClick={() => setActiveTab("provider-local")} className="turaen-hover-pill rounded-full border border-[#e5e7eb] bg-white px-4 py-2 text-xs font-medium text-[#111827]">Manage local models</button>
            </section>
          )}
{activeTab === "provider-gpu" && (
            <section className="max-w-xl space-y-5">
              <header>
                <h3 className="text-2xl font-semibold tracking-tight text-[#111827]">Billing &amp; Cloud GPU</h3>
                <p className="mt-2 text-sm text-[#6b7280]">Your self-hosted GPU runs on your own rented capacity. Only the active compute window is billed (2× Pay-As-You-Go).</p>
              </header>
              <div className="turaen-settings-card p-4">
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
              </div>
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
{activeTab === "permissions" && (
            <section className="max-w-2xl space-y-5">
              <header>
                <h3 className="text-2xl font-semibold tracking-tight text-[#111827]">Permissions</h3>
                <p className="mt-2 text-sm text-[#6b7280]">Control how much autonomy the agent has over files, the terminal and git.</p>
              </header>
              <div className="turaen-settings-card flex items-center justify-between px-4 py-3 text-sm">
                Auto-save drafts
                <button type="button" role="switch" aria-checked={preference.autosave !== "false"} data-on={preference.autosave !== "false"} onClick={() => savePreference("autosave", String(preference.autosave === "false"))} className="turaen-toggle-pill"><span /></button>
              </div>
              <div className="turaen-settings-card flex items-center justify-between px-4 py-3 text-sm">
                Git worktree isolation
                <button type="button" role="switch" aria-checked={preference.worktree === "true"} data-on={preference.worktree === "true"} onClick={() => savePreference("worktree", String(preference.worktree !== "true"))} className="turaen-toggle-pill"><span /></button>
              </div>
              <label className="turaen-settings-card flex items-center justify-between gap-5 px-4 py-3 text-sm">
                Approval mode
                <select value={preference.approval || "Ask before edits"} onChange={(event) => savePreference("approval", event.target.value)} className="rounded-full border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs outline-none">
                  {["Ask before edits", "Auto-approve file edits", "Full auto"].map((item) => <option key={item}>{item}</option>)}
                </select>
              </label>
              <label className="turaen-settings-card block p-4 text-sm">
                Custom system rules (.ideaairules)
                <textarea value={preference.systemRules || ""} onChange={(event) => savePreference("systemRules", event.target.value)} placeholder="Add project-specific guidance…" className="mt-3 min-h-32 w-full resize-y rounded-[14px] border border-[#e5e7eb] bg-white p-3 text-xs outline-none focus:border-[#111827]" />
              </label>
            </section>
          )}

          {activeTab === "skills" && (
            <section className="max-w-2xl space-y-6">
              <header>
                <div className="flex items-center gap-2">
                  <h3 className="text-2xl font-semibold tracking-tight">Local Skills</h3>
                  <span className="rounded-full bg-emerald-500/10 text-emerald-600 px-2 py-0.5 text-[11px] font-medium">100% Zero-Egress</span>
                </div>
                <p className="mt-2 text-sm text-[#6b7280]">
                  Modular local agent skills executing directly on your machine with no external telemetry.
                </p>
              </header>

              <div className="space-y-3">
                {skillsList.map((skill) => (
                  <div key={skill.id} className="rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] p-4 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold">{skill.name}</span>
                        <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px]">{skill.badge}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button type="button" onClick={() => handleCopySkill(skill)} className="grid h-7 w-7 place-items-center rounded-full border border-[#e5e7eb] hover:bg-black/5 text-xs">
                          {copiedSkillId === skill.id ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                        <input type="checkbox" checked={skill.enabled} onChange={() => handleToggleSkill(skill.id)} className="h-4 w-4 rounded accent-black cursor-pointer" />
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
                {plan.localEntitlement ? (
                  <span className="inline-flex h-9 items-center rounded-full border border-[#e5e7eb] px-4 text-xs font-medium text-[#777]">Local entitlement active</span>
                ) : (
                  <button type="button" onClick={async () => { const next = await savePlanState({ tier: isPro(plan) ? "free" : "pro", devPreview: !isPro(plan) }); onPlanChange?.(next) }} className="h-9 rounded-full border border-[#e5e7eb] px-4 text-xs font-medium hover:bg-black/5">{isPro(plan) ? "Disable dev preview" : "Enable Pro dev preview"}</button>
                )}
              </div>
              {billingError && <p role="alert" className="mt-2 text-xs text-red-600">{billingError}</p>}
              <p className="mt-3 text-[11px] text-[#888]">
                {plan.localEntitlement
                  ? "Localhost development sessions unlock the highest tier with unlimited prompts, files, and Night Shift tasks. Stripe checkout is bypassed only while running locally in development."
                  : "Dev preview is local-only and lets you test both tiers before connecting Stripe."}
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
              {githubAuth?.configured && <button type="button" onClick={() => { void AgentBridge.setGitHubToken("").then(() => { setGithubToken(""); setGithubAuth((current) => ({ ...current, configured: false, authenticated: false, source: "none" })); setGithubMessage("GitHub PAT removed.") }) }} className="mt-3 text-xs text-[#777] underline underline-offset-2">Remove saved PAT</button>}
              {githubMessage && <p role="status" className="mt-2 text-xs text-[#6b7280]">{githubMessage}</p>}
            </div>
            <label className="flex items-center justify-between rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] px-4 py-3 text-sm">Cloud sync<input type="checkbox" checked={preference.cloudSync === "true"} onChange={(event) => savePreference("cloudSync", String(event.target.checked))} className="accent-black" /></label>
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
            <header><h3 className="text-2xl font-semibold tracking-tight">Bring your own keys</h3><p className="mt-2 text-sm text-[#6b7280]">Keys stay in this app profile. Test a key to check that the provider accepts it.</p></header>
            {[
              { label: "OpenAI", key: "turaen_openai_api_key", url: "https://api.openai.com/v1/models", headers: (value: string) => ({ Authorization: `Bearer ${value}` }) },
              { label: "Anthropic", key: "turaen_anthropic_api_key", url: "https://api.anthropic.com/v1/models", headers: (value: string) => ({ "x-api-key": value, "anthropic-version": "2023-06-01" }) },
              { label: "Google Gemini", key: "turaen_google_api_key", url: "https://generativelanguage.googleapis.com/v1beta/models?key=", headers: (_value: string) => ({}), queryKey: true },
              { label: "OpenRouter", key: "turaen_openrouter_api_key", url: "https://openrouter.ai/api/v1/models", headers: (value: string) => ({ Authorization: `Bearer ${value}` }) },
            ].map((prov) => <div key={prov.key} className="rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] p-4"><label className="block text-sm font-medium">{prov.label}<input type="password" autoComplete="off" placeholder="Paste API key" defaultValue={typeof window !== "undefined" ? readStorage(prov.key) || "" : ""} onChange={(event) => writeStorage(prov.key, event.target.value)} className="mt-2 w-full rounded-[14px] border border-[#e5e7eb] bg-white px-3 py-2.5 font-normal outline-none focus:border-black" /></label><div className="mt-3 flex items-center justify-between gap-3"><button type="button" onClick={() => void testProviderKey(prov.label, prov.key, prov.url, prov.headers, "queryKey" in prov && prov.queryKey)} className="h-[32px] px-4 rounded-full border border-[#e5e7eb] text-xs hover:bg-[#f8f9fa]">Test connection</button><span role="status" className="text-[11px] text-[#777]">{keyTest[prov.label] || "Stored on this device"}</span></div></div>)}
          </section>}

          {activeTab === "general" && <section className="max-w-2xl space-y-5">
            <header><h3 className="text-2xl font-semibold tracking-tight">General</h3><p className="mt-2 text-sm text-[#6b7280]">Tune the workspace to your preferred environment.</p></header>
            {[
              { key: "theme", label: "Appearance", values: ["System", "Light", "Dark"] },
              { key: "language", label: "Language", values: ["English"] },
              { key: "startup", label: "On startup", values: ["Restore last workspace", "Open workspace picker", "Choose each time"] },
              { key: "typography", label: "Interface font", values: ["Turaen Sans"] },
              { key: "fontScale", label: "Typography scale", values: ["Compact", "Default", "Comfortable"] }
            ].map((item) => (
              <label key={item.key} className="flex items-center justify-between gap-5 rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] px-4 py-3 text-sm">
                <span>{item.label}</span>
                <select value={preference[item.key] || item.values[0]} onChange={(event) => savePreference(item.key, event.target.value)} className="max-w-[56%] rounded-full border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs text-[#000000] outline-none">
                  {item.values.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
            ))}
            <label className="flex items-center justify-between rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] px-4 py-3 text-sm">Auto-save drafts<input type="checkbox" checked={preference.autosave !== "false"} onChange={(event) => savePreference("autosave", String(event.target.checked))} className="accent-black" /></label>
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

          {activeTab === "agent" && <section className="max-w-2xl space-y-5">
            <header><h3 className="text-2xl font-semibold tracking-tight">Agent & Autonomy</h3><p className="mt-2 text-sm text-[#6b7280]">Choose how much control Turaen has while working.</p></header>
            <label className="flex items-center justify-between gap-5 rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] px-4 py-3 text-sm"><span>Approval mode</span><select value={preference.approval || "Ask before edits"} onChange={(event) => savePreference("approval", event.target.value)} className="rounded-full border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs outline-none">{["Ask before edits", "Auto-approve file edits", "Full auto"].map((item) => <option key={item}>{item}</option>)}</select></label>
            <label className="flex items-center justify-between rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] px-4 py-3 text-sm">Git worktree isolation<input type="checkbox" checked={preference.worktree === "true"} onChange={(event) => savePreference("worktree", String(event.target.checked))} className="accent-black" /></label>
            <label className="block rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] p-4 text-sm">Custom system rules (.ideaairules)<textarea value={preference.systemRules || ""} onChange={(event) => savePreference("systemRules", event.target.value)} placeholder="Add project-specific guidance…" className="mt-3 min-h-32 w-full resize-y rounded-[14px] border border-[#e5e7eb] bg-white p-3 text-xs outline-none focus:border-black" /></label>
          </section>}

          {activeTab === "terminal" && <section className="max-w-2xl space-y-5">
            <header><h3 className="text-2xl font-semibold tracking-tight">Terminal & Shell</h3><p className="mt-2 text-sm text-[#6b7280]">Configure the integrated project terminal.</p></header>
            {[
              { key: "shell", label: "Default shell", values: ["PowerShell", "CMD", "Git Bash", "WSL"] },
              { key: "terminalFontSize", label: "Font size", values: ["11", "12", "13", "14", "16"] }
            ].map((item) => (
              <label key={item.key} className="flex items-center justify-between rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] px-4 py-3 text-sm">{item.label}<select value={preference[item.key] || (item.key === "shell" ? "PowerShell" : "13")} onChange={(event) => savePreference(item.key, event.target.value)} className="rounded-full border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs outline-none">{item.values.map((value) => <option key={value}>{value}</option>)}</select></label>
            ))}
            <label className="flex items-center justify-between rounded-[20px] border border-[#e5e7eb] bg-[#ffffff] px-4 py-3 text-sm">Stream agent commands in terminal<input type="checkbox" checked={preference.liveStreaming !== "false"} onChange={(event) => savePreference("liveStreaming", String(event.target.checked))} className="accent-black" /></label>
          </section>}

          {activeTab === "keybindings" && <section className="max-w-xl space-y-5"><header><h3 className="text-2xl font-semibold tracking-tight">Keybindings</h3><p className="mt-2 text-sm text-[#6b7280]">Workspace shortcuts.</p></header><div className="rounded-[16px] border border-[#e5e7eb] p-4 text-sm">Enter sends · Shift + Enter inserts a line break</div></section>}

          {activeTab === "about" && <section className="max-w-xl space-y-5"><header><TuraenLogo className="mb-4 h-12 w-12 text-[#0A0A0A]" /><h3 className="text-2xl font-semibold tracking-tight">About Turaen</h3><p className="mt-2 text-sm text-[#6b7280]">A local-first engineering workspace with optional cloud providers.</p></header><p className="text-sm">Version 0.2.0 (2026–2027 Standard)</p><a href="https://turaen.com" target="_blank" rel="noreferrer" className="text-sm underline underline-offset-2">turaen.com</a></section>}
        </main>
      </section>
    </div>
  )
}
