"use client"

export type PlanStep = { id: string; title: string; state: "pending" | "running" | "completed" | "failed" }
export type WorkspaceChange = { path: string; before: string | null; after: string; additions: number; deletions: number; reverted?: boolean }

function lineDiff(before: string | null, after: string) {
  const lines = (s: string) => s.replace(/\r\n/g, "\n").match(/[^\n]*\n|[^\n]+$/g) || []
  const oldLines = lines(before ?? ""), newLines = lines(after)
  if (oldLines.length * newLines.length > 1_000_000) {
    let prefix = 0
    while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix++
    let oldEnd = oldLines.length
    let newEnd = newLines.length
    while (oldEnd > prefix && newEnd > prefix && oldLines[oldEnd - 1] === newLines[newEnd - 1]) { oldEnd--; newEnd-- }
    return [
      ...oldLines.slice(0, prefix).map((text) => ({ kind: "same" as const, text })),
      ...oldLines.slice(prefix, oldEnd).map((text) => ({ kind: "remove" as const, text })),
      ...newLines.slice(prefix, newEnd).map((text) => ({ kind: "add" as const, text })),
      ...oldLines.slice(oldEnd).map((text) => ({ kind: "same" as const, text })),
    ]
  }
  const width = newLines.length + 1
  const matrix = new Uint16Array((oldLines.length + 1) * width)
  for (let oldIndex = oldLines.length - 1; oldIndex >= 0; oldIndex--) {
    for (let newIndex = newLines.length - 1; newIndex >= 0; newIndex--) {
      const cell = oldIndex * width + newIndex
      matrix[cell] = oldLines[oldIndex] === newLines[newIndex]
        ? matrix[(oldIndex + 1) * width + newIndex + 1] + 1
        : Math.max(matrix[(oldIndex + 1) * width + newIndex], matrix[oldIndex * width + newIndex + 1])
    }
  }
  const rows: Array<{ kind: "add" | "remove" | "same"; text: string }> = []
  let oldIndex = 0
  let newIndex = 0
  while (oldIndex < oldLines.length || newIndex < newLines.length) {
    if (oldIndex < oldLines.length && newIndex < newLines.length && oldLines[oldIndex] === newLines[newIndex]) {
      rows.push({ kind: "same", text: oldLines[oldIndex++] }); newIndex++
    } else if (newIndex < newLines.length && (oldIndex >= oldLines.length || matrix[oldIndex * width + newIndex + 1] >= matrix[(oldIndex + 1) * width + newIndex])) {
      rows.push({ kind: "add", text: newLines[newIndex++] })
    } else {
      rows.push({ kind: "remove", text: oldLines[oldIndex++] })
    }
  }
  return rows
}

export function WorkspaceInspector({
  tab, onTabChange, steps, changes, onRevert, onAccept,
}: {
  tab: "plan" | "changes"
  onTabChange: (tab: "plan" | "changes") => void
  steps: PlanStep[]
  changes: WorkspaceChange[]
  onRevert: (change: WorkspaceChange) => void
  onAccept: (path: string) => void
}) {
  const current = changes.filter((change) => !change.reverted)
  const diffs = current.map((change) => ({ change, rows: lineDiff(change.before, change.after) }))
  const added = current.reduce((sum, item) => sum + item.additions, 0)
  const removed = current.reduce((sum, item) => sum + item.deletions, 0)
  return <aside className="flex h-full w-[min(390px,34vw)] min-w-[320px] shrink-0 flex-col border border-solid border-[var(--turaen-sidebar-card-border)] bg-[var(--turaen-surface)] text-[var(--workspace-text)]">
    <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--turaen-hairline)] px-3">
      <div className="turaen-segmented flex items-center gap-0.5 rounded-full border border-[var(--turaen-hairline-subtle)] bg-[var(--turaen-surface-muted)] p-0.5">
        <button onClick={() => onTabChange("plan")} className={`rounded-full px-3 py-1.5 text-[11px] font-medium transition-colors ${tab === "plan" ? "bg-[var(--turaen-surface)] text-[var(--turaen-ink)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]" : "text-[var(--turaen-ink-subtle)] hover:text-[var(--turaen-ink-muted)]"}`}>Implementation Plan</button>
        <button onClick={() => onTabChange("changes")} className={`rounded-full px-3 py-1.5 text-[11px] font-medium transition-colors ${tab === "changes" ? "bg-[var(--turaen-surface)] text-[var(--turaen-ink)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]" : "text-[var(--turaen-ink-subtle)] hover:text-[var(--turaen-ink-muted)]"}`}>Changes</button>
      </div>
      <span className="text-[10px] tabular-nums text-[var(--turaen-ink-subtle)]">{tab === "plan" ? `${steps.length} steps` : `${current.length} files`}</span>
    </div>
    {tab === "plan" ? <div className="min-h-0 flex-1 overflow-y-auto p-5">
      <p className="ideaai-subtle-text text-[10px] font-semibold uppercase tracking-[0.14em]">EXECUTION ROADMAP</p>
      <h2 className="mt-2 text-lg font-semibold tracking-tight text-[var(--workspace-text)]">Implementation plan</h2>
      {steps.length ? <ol className="mt-5 space-y-2">
        {steps.map((step, index) => <li key={step.id} className="ideaai-panel-muted flex gap-3 rounded-xl border p-3">
          <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-medium ${step.state === "completed" ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400" : step.state === "running" ? "bg-[var(--turaen-ink)] text-[var(--turaen-action-ink)]" : step.state === "failed" ? "bg-rose-500/12 text-rose-600 dark:text-rose-400" : "bg-[var(--turaen-hairline)] text-[var(--turaen-ink-subtle)]"}`}>{step.state === "completed" ? "✓" : step.state === "failed" ? "✗" : index + 1}</span>
          <span className="min-w-0 flex-1"><span className="block text-[12px] leading-5 text-[var(--workspace-text)]">{step.title}</span><span className={`mt-1 block text-[10px] font-medium capitalize ${step.state === "completed" ? "text-emerald-600 dark:text-emerald-400" : step.state === "running" ? "text-[var(--turaen-ink-muted)]" : step.state === "failed" ? "text-rose-600 dark:text-rose-400" : "text-[var(--turaen-ink-subtle)]"}`}>{step.state}</span></span>
        </li>)}
      </ol> : <div className="mt-5 rounded-xl border border-dashed border-[var(--workspace-border)] bg-[var(--workspace-panel-muted)] p-4 text-xs leading-5 text-[var(--turaen-ink-subtle)]">Send a request to see the agent’s execution plan here.</div>}
    </div> : <div className="min-h-0 flex-1 overflow-y-auto p-5">
      <div className="flex items-end justify-between"><div><p className="ideaai-subtle-text text-[10px] font-semibold uppercase tracking-[0.14em]">Working tree</p><h2 className="mt-2 text-lg font-semibold tracking-tight text-[var(--workspace-text)]">File changes</h2></div><span className="flex items-center gap-1.5 text-sm font-semibold tabular-nums"><b className="font-semibold text-emerald-600 dark:text-emerald-400">+{added}</b><b className="font-semibold text-rose-600 dark:text-rose-400">−{removed}</b></span></div>
      {current.length ? <div className="mt-5 space-y-3">{diffs.map(({ change, rows }) => <details key={change.path} open className="ideaai-panel-muted overflow-hidden rounded-xl border">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-3 text-[11px]"><span className="min-w-0 flex-1 truncate font-medium text-[var(--workspace-text)]">{change.path}</span><span className="shrink-0 rounded-full bg-emerald-500/10 px-1.5 py-0.5 font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">+{change.additions}</span><span className="shrink-0 rounded-full bg-rose-500/10 px-1.5 py-0.5 font-semibold tabular-nums text-rose-600 dark:text-rose-400">−{change.deletions}</span></summary>
        <pre aria-label={`Diff for ${change.path}`} className="max-h-60 overflow-auto border-t border-[var(--workspace-border-subtle)] bg-[var(--workspace-panel-muted)] p-3 text-[10px] leading-5 text-[var(--workspace-text-muted)]">{rows.slice(0, 260).map((row, index) => <span key={`${index}-${row.kind}`} className={`block whitespace-pre ${row.kind === "add" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : row.kind === "remove" ? "bg-rose-500/10 text-rose-700 dark:text-rose-400" : "text-[var(--turaen-ink-subtle)]"}`}><i className="mr-2 inline-block w-3 text-right not-italic opacity-60">{row.kind === "add" ? "+" : row.kind === "remove" ? "−" : " "}</i>{row.text || " "}</span>)}</pre>
        <div className="flex justify-end gap-2 border-t border-[var(--workspace-border-subtle)] p-2"><button type="button" onClick={() => onRevert(change)} className="rounded-full px-3 py-1.5 text-[10px] text-[var(--turaen-ink-muted)] hover:bg-[var(--turaen-hover)]">Revert</button><button type="button" onClick={() => onAccept(change.path)} className="turaen-action-pill rounded-full px-3 py-1.5 text-[10px]">Accept</button></div>
      </details>)}</div> : <div className="mt-5 rounded-xl border border-dashed border-[var(--workspace-border)] bg-[var(--workspace-panel-muted)] p-4 text-xs leading-5 text-[var(--turaen-ink-subtle)]">File edits made by the agent will appear here with real line counts and revert controls.</div>}
    </div>}
  </aside>
}
