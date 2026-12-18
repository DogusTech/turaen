"use client"

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { z } from "zod"
import { readStoredTheme, setThemePreference, subscribeToSystemTheme } from "@/lib/theme"

const schema = z.object({
  theme: z.enum(["light", "dark", "system"]).default("dark"),
  font: z.enum(["Geist Sans", "Turaen Sans"]).catch("Geist Sans"),
  zoom: z.union([z.literal(100), z.literal(110), z.literal(120), z.literal(130)]).default(110),
  accent: z.enum(["indigo", "cyan", "emerald"]).default("indigo"),
  density: z.enum(["compact", "comfortable"]).default("comfortable"),
  voiceEnabled: z.boolean().default(false), voiceId: z.string().regex(/^(auto|[a-zA-Z0-9]{10,50})$/).default("auto"),
  autoSpeak: z.boolean().default(false), idleEnabled: z.boolean().default(false),
  idleMinutes: z.union([z.literal(0), z.literal(2), z.literal(5), z.literal(10)]).default(5),
  micId: z.string().max(300).default(""), muted: z.boolean().default(false), localOnly: z.boolean().default(false),
  defaultModel: z.string().max(200).default("auto"), autonomy: z.enum(["Manual Review","Smart Guard","Full Autonomy"]).default("Manual Review"),
  handoff: z.enum(["manual","local-only"]).default("manual"), shell: z.enum(["PowerShell","CMD","Git Bash"]).default("PowerShell"),
  autoVerify: z.boolean().default(true), terminalFontSize: z.number().int().min(10).max(24).default(14),
  shareTaskMetrics: z.boolean().default(false),
})
export type WorkspaceSettings = z.infer<typeof schema>
const key = "turaen.workspace.settings.v1"
function applyNetworkPolicy(localOnly: boolean) {
  // Removing a CSP meta tag does not relax a policy Chromium already applied.
  const policy = document.querySelector("#workspace-no-network")
  if (!localOnly && policy) { window.location.reload(); return }
  if (!localOnly || policy) return
  const meta = document.createElement("meta")
  meta.id = "workspace-no-network"
  meta.httpEquiv = "Content-Security-Policy"
  meta.content = "connect-src 'none'; form-action 'none'; frame-src 'none'; img-src 'self' data: blob:; media-src blob: 'self'"
  document.head.append(meta)
}
export function workspaceBridge() {
  return (window as Window & {electronAPI?: {invoke(channel: string, ...args: unknown[]): Promise<unknown>}}).electronAPI
}
export function stepZoom(current: WorkspaceSettings["zoom"], direction: number) {
  return Math.max(100, Math.min(130, current + direction * 10)) as WorkspaceSettings["zoom"]
}
const Context = createContext<{settings: WorkspaceSettings; update(patch: Partial<WorkspaceSettings>): void; ready: boolean} | null>(null)
export function useWorkspaceSettings() {
  const value = useContext(Context)
  if (!value) throw new Error("Workspace settings provider is missing.")
  return value
}
export function WorkspaceSettingsProvider({children, fallback = null}: {children: ReactNode; fallback?: ReactNode}) {
  const [settings, set] = useState(() => schema.parse({}))
  const current = useRef(settings)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    let live = true
    async function load() {
      const native = await workspaceBridge()?.invoke("workspace-settings:get")
      const stored = localStorage.getItem(key)
      const next = schema.parse(native ?? (stored ? JSON.parse(stored) : {theme: readStoredTheme()}))
      if (live) { applyNetworkPolicy(next.localOnly); current.current = next; set(next); setReady(true) }
    }
    void load().catch(err => { if (live) setError(`Could not load workspace settings: ${err.message}`) })
    function sync(e: StorageEvent) {
      if (e.key !== key || !e.newValue) return
      try { const next = schema.parse(JSON.parse(e.newValue)); applyNetworkPolicy(next.localOnly); current.current = next; set(next) } catch { setError("Invalid workspace settings in storage.") }
    }
    window.addEventListener("storage", sync)
    return () => { live = false; window.removeEventListener("storage", sync) }
  }, [])
  const update = useCallback((patch: Partial<WorkspaceSettings>) => {
    const next = schema.parse({...current.current, ...patch})
    current.current = next; set(next)
    try { localStorage.setItem(key, JSON.stringify(next)); setError("") } catch { setError("Workspace settings could not be saved to browser storage.") }
    if (next.localOnly) applyNetworkPolicy(true)
    const sync = workspaceBridge()?.invoke("workspace-settings:set", next)
    if (sync) void sync.then(()=>{if(!current.current.localOnly) applyNetworkPolicy(false)}).catch(err => setError(`Desktop settings sync failed: ${err.message}`))
    else applyNetworkPolicy(next.localOnly)
  }, [])
  useEffect(() => {
    if (!ready) return
    const root = document.documentElement
    const paint = () => {
      const resolved = setThemePreference(settings.theme)
      document.body.classList.toggle("dark", resolved === "dark")
      document.body.classList.toggle("light", resolved === "light")
      void workspaceBridge()?.invoke("theme:set", resolved).catch(err => setError(err.message))
    }
    paint()
    root.style.setProperty("--font-sans", settings.font === "Turaen Sans" ? '"Turaen Sans", sans-serif' : 'var(--font-geist-sans), system-ui, sans-serif')
    root.style.setProperty("--workspace-accent", {indigo:"#6366F1",cyan:"#06B6D4",emerald:"#10B981"}[settings.accent])
    root.style.setProperty("--workspace-terminal-size", `${settings.terminalFontSize}px`)
    root.dataset.workspaceDensity = settings.density
    root.style.zoom = workspaceBridge() ? "" : String(settings.zoom / 100)
    void workspaceBridge()?.invoke("workspace-settings:zoom", settings.zoom).catch(err => setError(err.message))
    const unsubscribe = subscribeToSystemTheme(paint)
    return () => { unsubscribe(); root.style.removeProperty("--font-sans") }
  }, [settings, ready])
  useEffect(() => {
    if (!ready) return
    const shortcut = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !["=", "+", "-", "0"].includes(e.key)) return
      e.preventDefault(); update({zoom: e.key === "0" ? 110 : stepZoom(current.current.zoom, e.key === "-" ? -1 : 1)})
    }
    window.addEventListener("keydown", shortcut)
    return () => window.removeEventListener("keydown", shortcut)
  }, [ready, update])
  return <Context.Provider value={{settings, update, ready}}>{error && <div role="alert">{error}</div>}{ready ? children : fallback}</Context.Provider>
}
