import "server-only"
import { createHash } from "node:crypto"
import { getAdminDb } from "@/lib/firebase-admin"
import { isLocalDevRequest } from "@/lib/server/entitlement"
import { FREE_MONTHLY_QUOTA_UNITS, PRO_MONTHLY_QUOTA_UNITS, MANAGED_REQUESTS_PER_MINUTE, HOSTED_OLLAMA_REQUESTS_PER_DAY, requestQuotaCost, requiresProForModel } from "@/lib/plan-entitlements"
import { verifiedUid } from "./auth"
import { encryptedSnapshot, hostedInput, sessionInput, snapshotInput, snapshotId } from "./policy"
import { generate, ollamaConnection } from "./ollama"
import { actorKey, createItem, findItem, privateBlob, readPrivateBlob, reserve } from "./store"
import { boundedFetch, CloudError, readJson, within } from "./transport"
import { dependency, inOperation, operation } from "./insights"

const out = (data: object, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } })
const fingerprint = (record: object) => createHash("sha256").update(JSON.stringify(record)).digest("hex")

export async function paid(uid: string) {
  const record = await within(getAdminDb().collection("azureBilling").doc(uid).get())
  const sub = record.data()?.subscription
  if (!sub) return false
  const secret = process.env.STRIPE_SECRET_KEY || process.env.STRIPE_API_KEY
  if (!secret || !/^sub_[a-z\d]+$/i.test(sub)) throw new CloudError(503, "Unable to verify subscription.")
  const response = await boundedFetch(`https://api.stripe.com/v1/subscriptions/${sub}`, { headers: { authorization: `Bearer ${secret}` } })
  if (response.status === 404) return false
  if (!response.ok) throw new CloudError(503, "Unable to verify subscription.")
  const subscription = await readJson(response, 131072)
  return ["active", "trialing"].includes(subscription.status) && subscription.metadata?.turaen_uid === uid && subscription.metadata?.turaen_plan === "pro"
}

async function run(request: Request, kind: "ollama" | "telemetry" | "snapshot") {
  if (request.method !== "GET" && !/^application\/json(?:;|$)/i.test(request.headers.get("content-type") || "")) throw new CloudError(415, "JSON required.")
  const uid = await verifiedUid(request)
  const pk = actorKey(uid)
  const now = new Date().toISOString()
  const day = now.slice(0, 10)
  if (kind === "snapshot" && request.method === "GET") {
    const id = snapshotId.safeParse(new URL(request.url).searchParams.get("snapshotId"))
    if (!id.success) throw new CloudError(400, "Invalid snapshot identifier.")
    await reserve(pk, `restore-${day}`, 240, 8)
    const blob = await readPrivateBlob(`users/${pk}/encrypted/${id.data}.json`)
    const data = encryptedSnapshot.safeParse(blob)
    if (!data.success || data.data.snapshotId !== id.data) throw new CloudError(503, "Invalid backup envelope.")
    const { ciphertext, iv, salt } = data.data
    return { snapshotId: id.data, ciphertext, iv, salt }
  }
  const input = await readJson(request, kind === "snapshot" ? 360000 : 8192, 400)
  if (kind === "ollama") {
    const parsed = hostedInput.safeParse(input)
    if (!parsed.success) throw new CloudError(400, "Approve a public prompt only; file context, credentials and history are not accepted.")
    const { requestId, prompt } = parsed.data
    const model = process.env.AZURE_OLLAMA_MODEL || "qwen2.5-coder:3b"
    if (!["qwen2.5-coder:3b", "qwen2.5-coder:7b", "qwen3:8b"].includes(model)) throw new CloudError(503, "Unsupported configured hosted model.")
    const local = isLocalDevRequest(request) && !process.env.VERCEL && (process.env.NODE_ENV === "development" || ["localhost", "127.0.0.1", "[::1]"].includes(new URL(request.url).hostname))
    const pro = local || await paid(uid)
    if (requiresProForModel("Cloud", model, { tier: pro ? "pro" : "free", devPreview: false })) throw new CloudError(402, "This hosted model requires Pro.", true)
    const connection = await ollamaConnection()
    const id = `inference-${requestId}`
    const tier = pro ? "pro" : "free"
    await reserve(pk, `inference-admission-${day}`, local ? Infinity : HOSTED_OLLAMA_REQUESTS_PER_DAY[tier], MANAGED_REQUESTS_PER_MINUTE[tier], 1, !pro)
    if (!await createItem({ pk, id, kind: "inference-attempt", at: now, model, ttl: 35 * 86400 }))
      throw new CloudError(409, "Request was already submitted; it will not be rerun.")
    await reserve(pk, `quota-${day.slice(0, 7)}`, local ? Infinity : pro ? PRO_MONTHLY_QUOTA_UNITS : FREE_MONTHLY_QUOTA_UNITS,
      MANAGED_REQUESTS_PER_MINUTE[tier], requestQuotaCost(model, "Cloud", "medium"), !pro)
    const response = await dependency("hosted-model", () => generate(connection, model, prompt, request.signal), () => 200)
    return { response, model, requestId }
  }
  const parsed = kind === "snapshot" ? snapshotInput.safeParse(input) : sessionInput.safeParse(input)
  if (!parsed.success) throw new CloudError(400, "Invalid metadata. Do not send file names, source, prompts or diffs.")
  const data = parsed.data
  const uuid = "eventId" in data ? data.eventId : data.snapshotId
  const id = `${kind}-${uuid}`
  await reserve(pk, `${kind}-limit-${day}`, kind === "snapshot" ? 96 : 480, kind === "snapshot" ? 4 : 12)
  const digest = fingerprint(data)
  const metadata = "ciphertext" in data ? { format: "encrypted-v1", bytes: Buffer.byteLength(data.ciphertext, "base64") } : data
  const created = await createItem({ pk, id, kind, at: now, ...metadata, digest, ttl: 35 * 86400 })
  if (!created && (await findItem(pk, id))?.digest !== digest) throw new CloudError(409, "Identifier already used with different metadata.")
  if ("snapshotId" in data) {
    const prefix = "ciphertext" in data ? "encrypted" : data.kind
    const stored = await privateBlob(`users/${pk}/${prefix}/${uuid}.json`, Buffer.from(JSON.stringify(data)))
    if (!stored && fingerprint(await readPrivateBlob(`users/${pk}/${prefix}/${uuid}.json`)) !== digest)
      throw new CloudError(409, "Identifier already used with different backup.")
  }
  return { success: true }
}

export async function workload(request: Request, kind: "ollama" | "snapshot" | "telemetry") {
  const failure = (err: unknown) => {
    const safe = err instanceof CloudError ? err : new CloudError(503, "Cloud service unavailable. No result was confirmed.")
    return out({ error: safe.message, ...(safe.upgrade ? { upgradeTier: "pro", checkoutPath: "/api/billing/checkout" } : {}) }, safe.status)
  }
  try {
    if (kind !== "ollama") return out(await run(request, kind))
    await verifiedUid(request)
    const ctx = operation("ollama.hosted")
    return await inOperation(ctx, async () => {
      let result
      try { result = out(await run(request, kind)) } catch (err) { result = failure(err); if (result.status >= 500) ctx.exception() }
      ctx.finish(result.status)
      return result
    })
  } catch (err) { return failure(err) }
}
