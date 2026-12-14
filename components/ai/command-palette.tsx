"use client"

import { useEffect, useMemo, useState } from "react"
import { ArrowRight, Command, GitBranch, Moon, Settings2, Sparkles } from "lucide-react"

type PaletteAction = { id: string; label: string; detail: string; icon: typeof Command; run: () => void }

export function CommandPalette({ isOpen, onClose, onOpenNightShift, onOpenSettings, onOpenBilling, onRunGit, onFocusComposer, onSwitchModel, onRunCommand }: {
  isOpen: boolean
  onClose: () => void
  onOpenNightShift: () => void
  onOpenSettings: () => void
  onOpenBilling: () => void
  onRunGit: () => void
  onFocusComposer: () => void
  onSwitchModel: () => void
  onRunCommand: (command: string) => void
}) {
  const [query, setQuery] = useState("")
  useEffect(() => { if (isOpen) setQuery("") }, [isOpen])
  const actions = useMemo<PaletteAction[]>(() => [
    { id: "model", label: "Switch model", detail: "Open the model picker", icon: Sparkles, run: onSwitchModel },
    { id: "nightshift", label: "Open Night Shift", detail: "Queue autonomous work", icon: Moon, run: onOpenNightShift },
    { id: "billing", label: "Account & Billing", detail: "Manage your Turaen plan", icon: Sparkles, run: onOpenBilling },
    { id: "settings", label: "Open Settings", detail: "Configure the workspace", icon: Settings2, run: onOpenSettings },
    { id: "git", label: "Open Git changes", detail: "Inspect the current repository", icon: GitBranch, run: onRunGit },
    { id: "composer", label: "Focus composer", detail: "Start typing a task", icon: Command, run: onFocusComposer },
    { id: "explain", label: "Run /explain", detail: "Explain selected context", icon: Command, run: () => onRunCommand("/explain") },
    { id: "fix", label: "Run /fix", detail: "Inspect and fix the workspace", icon: Command, run: () => onRunCommand("/fix") },
    { id: "test", label: "Run /test", detail: "Generate and run tests", icon: Command, run: () => onRunCommand("/test") },
    { id: "pr", label: "Run /pr", detail: "Prepare a pull request", icon: GitBranch, run: () => onRunCommand("/pr") },
  ], [onFocusComposer, onOpenBilling, onOpenNightShift, onOpenSettings, onRunCommand, onRunGit, onSwitchModel])
  const filtered = actions.filter((item) => `${item.label} ${item.detail}`.toLowerCase().includes(query.toLowerCase()))
  if (!isOpen) return null
  return <div className="turaen-modal-overlay fixed inset-0 z-[130] flex items-start justify-center p-4" onMouseDown={onClose}><section role="dialog" aria-modal="true" aria-label="Command palette" onMouseDown={(event) => event.stopPropagation()} className="turaen-command-palette mx-auto mt-[9vh] flex max-h-[68vh] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl"><div className="flex shrink-0 items-center gap-3 border-b border-[var(--turaen-hairline-subtle)] px-4"><Command size={15} className="shrink-0 text-[var(--turaen-ink-subtle)]" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") onClose(); if (event.key === "Enter" && filtered[0]) { filtered[0].run(); onClose() } }} placeholder="Search commands…" className="h-11 min-w-0 flex-1 bg-transparent text-[13px] text-[var(--turaen-ink)] outline-none placeholder:text-[var(--turaen-ink-subtle)]" /><kbd className="turaen-kbd shrink-0">ESC</kbd></div><div className="min-h-0 flex-1 overflow-y-auto p-1.5">{filtered.map((item) => { const Icon = item.icon; return <button key={item.id} type="button" onClick={() => { item.run(); onClose() }} className="turaen-command-row flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-[var(--turaen-hairline-subtle)] bg-[var(--turaen-surface-muted)] text-[var(--turaen-ink-muted)]"><Icon size={14} /></span><span className="min-w-0 flex-1"><span className="block text-[13px] font-medium text-[var(--turaen-ink)]">{item.label}</span><span className="block text-[11px] text-[var(--turaen-ink-subtle)]">{item.detail}</span></span><ArrowRight size={14} className="shrink-0 text-[var(--turaen-ink-subtle)]" /></button> })}{filtered.length === 0 && <p className="px-3 py-6 text-center text-xs text-[var(--turaen-ink-subtle)]">No matching commands</p>}</div><div className="flex shrink-0 items-center gap-3 border-t border-[var(--turaen-hairline-subtle)] px-4 py-2 text-[10px] text-[var(--turaen-ink-subtle)]"><span className="inline-flex items-center gap-1"><kbd className="turaen-kbd">↵</kbd> run</span><span className="inline-flex items-center gap-1"><kbd className="turaen-kbd">esc</kbd> close</span><span className="ml-auto">Turaen command center</span></div></section></div>
}
