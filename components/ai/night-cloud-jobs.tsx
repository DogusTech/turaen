"use client"
import { useEffect, useRef, useState } from "react"
import { onAuthStateChanged } from "firebase/auth"
import { auth } from "@/lib/firebase"
import { workspaceCloudRequest } from "@/lib/azure-workspace-client"

type Job = { jobId: string; state: string; createdAt: string; result?: string }

export function NightCloudJobs({ titles, onUpgrade }: { titles: string[]; onUpgrade?: (reason: string) => void }) {
  const [uid, setUid] = useState("")
  useEffect(() => onAuthStateChanged(auth, user => setUid(user && !user.isAnonymous ? user.uid : "")), [])
  return uid ? <JobForm key={uid} uid={uid} titles={titles} onUpgrade={onUpgrade} /> : <section className="space-y-2 rounded-3xl border p-5"><h3 className="text-sm font-medium">Cloud Night Shift</h3><p className="text-xs">Sign in to run cloud jobs. Local models and your own API keys never require an account.</p><div className="flex gap-4 text-xs underline"><a href="/signup?returnTo=%2Fmac-test">Sign up</a><a href="/signin?returnTo=%2Fmac-test">Sign in</a></div></section>
}

function JobForm({ uid, titles, onUpgrade }: { uid: string; titles: string[]; onUpgrade?: (reason: string) => void }) {
  const [brief, setBrief] = useState("")
  const [jobs, setJobs] = useState<Job[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [approved, approve] = useState(false)
  const retry = useRef({ brief: "", id: "" })
  async function run(action: "submit" | "read", jobId?: string) {
    if (busy || auth.currentUser?.uid !== uid) return
    setBusy(true); setMessage("")
    try {
      if (action === "submit" && !approved) return
      const prompt = brief.trim()
      if (action === "submit" && jobId) retry.current = { brief: prompt, id: jobId }
      else if (action === "submit" && retry.current.brief !== prompt) retry.current = { brief: prompt, id: crypto.randomUUID() }
      const res = await workspaceCloudRequest("night-shift", action === "submit"
        ? { body: { consent: true, requestId: retry.current.id, prompt } } : { jobId })
      if (res.jobs) { setJobs(res.jobs); if (!res.jobs.length) setMessage("No cloud jobs in the past seven days.") }
      else setJobs(previous => [res, ...previous.filter(j => j.jobId !== res.jobId)])
      if (action === "submit") { setBrief(""); approve(false); retry.current = { brief: "", id: "" } }
    } catch (err) {
      if ((err as { upgradeTier?: string }).upgradeTier === "pro") onUpgrade?.("Cloud Night Shift requires Pro.")
      setMessage(err instanceof Error ? err.message : "Could not confirm cloud job status.")
    } finally { setBusy(false) }
  }
  return <section className="space-y-3 rounded-3xl border p-5">
    <h3 className="text-sm font-medium">Cloud Night Shift</h3>
    <p className="text-xs text-muted-foreground">Queue a public coding task. The cloud agent drafts a solution, reviews it, and returns the result with a verification step. It cannot see your files or run commands.</p>
    {titles.length > 0 && <select aria-label="Copy a queued title into the public brief" value="" onChange={e => { setBrief(e.target.value); approve(false) }}>
      <option value="">Use a queued task title…</option>
      {titles.map((title, i) => <option key={i} value={title}>{title}</option>)}
    </select>}
    <textarea aria-label="Public task brief" className="block w-full rounded-xl border bg-transparent p-2 text-xs" value={brief} maxLength={2000}
      onChange={e => { setBrief(e.target.value); approve(false) }} />
    <label className="flex gap-2 text-xs"><input type="checkbox" checked={approved} onChange={e => approve(e.target.checked)} />
      I reviewed this brief and approve sending it to Azure.</label>
    <div className="flex gap-4 text-xs">
      <button disabled={busy || !approved || !brief.trim()} onClick={() => void run("submit")}>Queue cloud job</button>
      <button disabled={busy} onClick={() => void run("read")}>Refresh jobs</button>
    </div>
    <div role="status" className="space-y-2 text-xs">{message}
      {jobs.map(job => <div key={job.jobId}><button disabled={busy} onClick={() => void run("read", job.jobId)}>
        {new Date(job.createdAt).toLocaleString()} · {job.state} · View
      </button>{job.state === "dispatching" && <button className="ml-2" disabled={busy || !approved || !brief.trim()}
        onClick={() => void run("submit", job.jobId)}>Retry with matching reviewed brief</button>}
        {job.result && <p className="mt-2 whitespace-pre-wrap">{job.result}</p>}</div>)}
    </div>
  </section>
}
