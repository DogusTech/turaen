import "server-only"
import { createHash, timingSafeEqual } from "node:crypto"
import { isLocalDevRequest } from "@/lib/server/entitlement"
import { isLocalhostHostname } from "@/lib/plan-entitlements"
import { verifiedUid } from "./auth"
import { hostedInput, snapshotId } from "./policy"
import { operation, dependency, inOperation } from "./insights"
import { ollamaConnection, generate } from "./ollama"
import { actorKey, createItem, findItem, recentItems, replaceItem, reserve } from "./store"
import { receiveJob, sendJob } from "./night-bus"
import { paid } from "./workloads"
import { CloudError, readJson } from "./transport"
import { safeFailure } from "./conversations"

const hash = (s: string) => createHash("sha256").update(s).digest("hex")
const ttl = 7 * 86400
const projection = (item: Record<string, any>, detail = false) => ({
  jobId: item.jobId, state: item.state, createdAt: item.createdAt, updatedAt: item.updatedAt,
  ...(detail && item.state === "completed" && { result: item.result }),
})
const response = (data: object, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } })
function record(item: Record<string, any>) {
  return Object.fromEntries(Object.entries(item).filter(([key]) => !key.startsWith("_"))) as { pk: string; id: string; [k: string]: any }
}

async function submit(request: Request, uid: string, pk: string) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get("content-type") || "")) throw new CloudError(415, "JSON required.")
  const parsed = hostedInput.safeParse(await readJson(request, 10000, 400))
  if (!parsed.success) throw new CloudError(400, "Submit only a reviewed public task brief and explicit consent.")
  const { requestId: jobId, prompt } = parsed.data
  const local = !process.env.VERCEL && isLocalDevRequest(request) && (process.env.NODE_ENV === "development" || isLocalhostHostname(new URL(request.url).hostname))
  if (!local && !await paid(uid)) throw new CloudError(402, "Cloud Night Shift requires Pro.", true)
  const id = `job-${jobId}`, now = new Date().toISOString(), digest = hash(prompt)
  let item = await findItem(pk, id)
  if (!item) {
    await reserve(pk, `night-budget-${now.slice(0, 10)}`, local ? Infinity : 96, 8)
    await createItem({ id, pk, jobId, prompt, digest, kind: "night-job", state: "dispatching", createdAt: now, updatedAt: now, attempts: 0, ttl })
    item = await findItem(pk, id)
  }
  if (!item) throw new CloudError(503, "Could not confirm job creation.")
  if (item.digest !== digest) throw new CloudError(409, "Job identifier is already in use.")
  if (item.state === "dispatching") {
    await sendJob(pk, jobId)
    // A consumer may claim a dispatching job before the producer records acceptance.
    await replaceItem({ ...record(item), state: "queued", updatedAt: new Date().toISOString() }, item._etag)
    item = await findItem(pk, id)
    if (!item) throw new CloudError(503, "Could not confirm queued state.")
  }
  return response(projection(item, true), ["completed", "failed"].includes(item.state) ? 200 : 202)
}

async function read(request: Request, pk: string) {
  const id = new URL(request.url).searchParams.get("jobId")
  if (id === null) return response({ jobs: (await recentItems(pk, "night-job")).map(item => projection(item)) })
  const parsed = snapshotId.safeParse(id)
  if (!parsed.success) throw new CloudError(400, "Invalid job identifier.")
  const item = await findItem(pk, `job-${parsed.data}`)
  if (!item) throw new CloudError(404, "Cloud job not found.")
  return response(projection(item, true))
}

async function processOne() {
  const message = await receiveJob()
  if (!message) return response({ processed: false })
  try {
  const { pk, jobId } = message.value ?? {}
  if (typeof pk !== "string" || !/^[a-f\d]{64}$/.test(pk) || !snapshotId.safeParse(jobId).success)
    throw new CloudError(503, "Invalid queue message.") // Broker maxDeliveryCount handles poison messages.
  const id = `job-${jobId}`, item = await findItem(pk, id)
  if (!item) throw new CloudError(503, "Queued job state is not visible.")
  if (item.state === "completed" || item.state === "failed") {
    await message.complete()
    return response({ processed: false })
  }
  if (item.state === "running" && item.leaseUntil > Date.now()) return response({ processed: false })
  const claimed = { ...record(item), state: "running", leaseUntil: Date.now() + 90_000,
    attempts: item.attempts + 1, updatedAt: new Date().toISOString() }
  if (!await replaceItem(claimed, item._etag)) return response({ processed: false })
  const lease = await findItem(pk, id)
  if (!lease || lease.attempts !== claimed.attempts || lease.state !== "running") return response({ processed: false })
  const terminal = { ...record(lease), updatedAt: new Date().toISOString(), state: "failed", result: undefined as string | undefined }
  // Each claim runs a bounded draft/review pair. Neither pass receives shell or repository access.
  let failed = false
  if (lease.attempts <= 3) {
    try {
      const connection=await ollamaConnection(),model=process.env.AZURE_OLLAMA_MODEL||"qwen2.5-coder:3b"
      const ask=(instruction:string)=>dependency("hosted-model",()=>generate(connection,model,instruction,AbortSignal.timeout(35000)),()=>200)
      const draft=await ask(`Work through the following public coding task. Produce a concrete proposed solution, example code or diagnosis as appropriate. State any assumptions. You have no checkout or shell; never invent file changes or test results.\n\nTask: ${lease.prompt}`)
      const result=await ask(`Review the draft against the task, correct mistakes, and return the final deliverable and a short, reproducible verification step. Distinguish proposed work from observed results. You cannot access a repository or execute commands.\n\nTask: ${lease.prompt}\n\nDraft:\n${draft.slice(0,6000)}`)
      terminal.result = result
      terminal.state = "completed"
    } catch {
      failed = true
      if (lease.attempts < 3) {
        await replaceItem({ ...record(lease), state: "queued", leaseUntil: 0, updatedAt: new Date().toISOString() }, lease._etag)
        throw new CloudError(503, "Processing failed; the broker will redeliver.")
      }
    }
  } else failed = true
  const final = { ...terminal, prompt: undefined, leaseUntil: undefined, updatedAt: new Date().toISOString() }
  if (!await replaceItem(final, lease._etag)) throw new CloudError(503, "Cloud job lease lost.")
  await message.complete()
  if (failed) throw new CloudError(502, "Cloud job exhausted its processing attempts.")
  return response({ processed: true })
  } finally {await message.close()}
}

export async function nightJobs(request: Request, worker = false) {
  try {
    let uid = ""
    if (worker) {
      const secret = process.env.NIGHT_SHIFT_WORKER_SECRET || ""
      if (secret.length < 32 || !timingSafeEqual(Buffer.from(hash(`Bearer ${secret}`)), Buffer.from(hash(request.headers.get("authorization") || ""))))
        throw new CloudError(401, "Worker authorization required.")
    } else uid = await verifiedUid(request)
    const ctx = operation(worker ? "night.worker" : request.method === "GET" ? "night.jobs.read" : "night.jobs.create")
    return inOperation(ctx, async () => {
      let result
      try { result = worker ? await processOne() : request.method === "GET" ? await read(request, actorKey(uid)) : await submit(request, uid, actorKey(uid)) }
      catch (err) { result = safeFailure(err); if (result.status >= 500) ctx.exception() }
      ctx.finish(result.status)
      return result
    })
  } catch (err) { return safeFailure(err) }
}
