export type ActionLabel = { kind: "view" | "search" | "edit" | "run" | "thinking"; path?: string; target?: string }
export type ActionResult = { additions?: number; deletions?: number; exitCode?: number; count?: number; files?: string[]; range?: [number, number] }
export type WorkspaceEvent = ActionLabel & ActionResult & {
  id: string; started: number; ended?: number; state: "active" | "done" | "failed" | "interrupted"
}
export type EmitActivity = (event: WorkspaceEvent) => void

/** Only the allowlisted evidence is emitted; never copy a model reply, tool arguments or output. */
export async function observe<T>(emit: EmitActivity, label: ActionLabel, work: () => Promise<T>,
  evidence: (value: T) => ActionResult & { success?: boolean } = () => ({})): Promise<T> {
  const event: WorkspaceEvent = { ...label, id: crypto.randomUUID(), started: Date.now(), state: "active" }
  emit(event)
  try {
    const value = await work()
    const { success, exitCode, additions, deletions, count, files, range } = evidence(value)
    emit({ ...event, ended: Date.now(), state: success === false || (typeof exitCode === "number" && exitCode !== 0) ? "failed" : "done",
      exitCode, additions, deletions, count, files, range })
    return value
  } catch (error) {
    emit({ ...event, ended: Date.now(), state: "failed" })
    throw error
  }
}

export function mergeEvent(events: WorkspaceEvent[], next: WorkspaceEvent) {
  return events.some(e => e.id === next.id) ? events.map(e => e.id === next.id ? next : e) : [...events, next]
}
