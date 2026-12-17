import "server-only"
import { randomUUID } from "node:crypto"
import { verifiedUid } from "./auth"
import { dependency, inOperation, operation } from "./insights"
import { actorKey, reserve } from "./store"
import { paid } from "./workloads"
import { isLocalDevRequest } from "@/lib/server/entitlement"
import { FREE_MONTHLY_QUOTA_UNITS, PRO_MONTHLY_QUOTA_UNITS, MANAGED_REQUESTS_PER_MINUTE, requiresProForModel, requestQuotaCost } from "@/lib/plan-entitlements"
import { ALLOWED_CLOUD_MODEL, AZURE_RESPONSES_MODEL } from "@/lib/model-capabilities"
import { sessionsConfigured, createItem, findItem, recentItems, replaceItem } from "./session-store"
import { CloudError } from "./transport"
import { snapshotId } from "./policy"
import { scheduleTrafficPulse } from "./traffic-pulse"

const ttl = 35 * 86400
type Provider = "foundry" | "responses"
type Observe = <T extends { ok: boolean; status?: number }>(work: () => Promise<T>, stream?: boolean, signal?: AbortSignal) => Promise<T>

function publicState(item: Record<string, any>) {
  return { sessionId: item.sessionId, provider: item.provider, state: item.state, turnCount: item.turnCount,
    messageCount: item.messageCount, createdAt: item.createdAt, updatedAt: item.updatedAt }
}

async function start(pk: string, sessionId: string, provider: Provider, count: number) {
  const id = `conversation-${sessionId}`, turn = randomUUID()
  for (let i = 0; i < 4; i++) {
    const old = await findItem(pk, id), now = new Date().toISOString()
    const item = { pk, id, kind: "conversation", sessionId, turn, ttl, provider, state: "running",
      createdAt: old?.createdAt || now, updatedAt: now, turnCount: (old?.turnCount || 0) + 1, messageCount: Math.min(count, 100000) }
    if (old ? await replaceItem(item, old._etag) : await createItem(item)) return async (code: number) => {
      const current = await findItem(pk, id)
      // A slow reply must not overwrite a newer concurrent turn's state.
      if (current?.turn === turn) await replaceItem({ ...item, updatedAt: new Date().toISOString(),
        state: code === 499 ? "cancelled" : code < 400 ? "completed" : "failed" }, current._etag)
    }
  }
  throw new CloudError(503, "Conversation state is busy.")
}

export const safeFailure = (err: unknown) => {
  const safe = err instanceof CloudError ? err : new CloudError(503, "Cloud service unavailable.")
  return Response.json({ error: safe.message, ...(safe.status === 401 && { signInPath: "/signin" }),
    ...(safe.upgrade && { upgradeTier: "pro", checkoutPath: "/api/billing/checkout" }) },
    { status: safe.status, headers: { "cache-control": "no-store", ...(safe.retryAfter && { "retry-after": String(safe.retryAfter) }) } })
}

export async function managedChat(request: Request, session: unknown, provider: Provider, count: number, depth: string, work: (observe: Observe) => Promise<Response>) {
  let uid: string
  try { uid = await verifiedUid(request) } catch (err) { return safeFailure(err) }
  const ctx = operation("chat.managed")
  return inOperation(ctx, async () => {
    let save: ((code: number) => Promise<void>) | undefined
    let done = false
    async function finish(code: number) {
      if (done) return
      done = true
      try { await save?.(code) } catch { ctx.exception() }
      if (code >= 500) ctx.exception()
      ctx.finish(code)
      if (code < 400) scheduleTrafficPulse()
    }
    try {
      const value = request.headers.get("x-turaen-session-id") ?? session
      const parsed = value == null ? null : snapshotId.safeParse(value)
      if (parsed && !parsed.success) throw new CloudError(400, "Invalid session identifier.")
      const pk = actorKey(uid)
      if (!isLocalDevRequest(request)) {
        const model = provider === "responses" ? AZURE_RESPONSES_MODEL : ALLOWED_CLOUD_MODEL
        const pro = await paid(uid)
        if (requiresProForModel("Cloud", model, { tier: pro ? "pro" : "free", devPreview: false }))
          throw new CloudError(402, "This managed model requires Pro. Upgrade or select the Flash model.", true)
        await reserve(pk, `quota-${new Date().toISOString().slice(0, 7)}`, pro ? PRO_MONTHLY_QUOTA_UNITS : FREE_MONTHLY_QUOTA_UNITS,
          MANAGED_REQUESTS_PER_MINUTE[pro ? "pro" : "free"], requestQuotaCost(model, "Cloud", depth), !pro)
      }
      if (parsed?.success && sessionsConfigured()) save = await start(pk, parsed.data, provider, count)
      const response = await work(async (call, stream, signal) => {
        try {
          const status = (r: { ok: boolean; status?: number }) => r.ok ? 200 : r.status && r.status >= 400 ? r.status : 502
          const result = await dependency(provider, call, status)
          if (stream) await finish(signal?.aborted ? 499 : status(result))
          return result
        } catch (err) { if (stream) await finish(signal?.aborted ? 499 : 502); throw err }
      })
      if (!response.headers.get("content-type")?.startsWith("text/event-stream")) await finish(response.status)
      return response
    } catch (err) {
      const response = safeFailure(err)
      await finish(response.status)
      return response
    }
  })
}

export async function conversations(request: Request) {
  try {
    const pk = actorKey(await verifiedUid(request))
    const ctx = operation("conversation.read")
    return await inOperation(ctx, async () => {
      try {
        const value = new URL(request.url).searchParams.get("sessionId")
        let data
        if (value !== null) {
          const parsed = snapshotId.safeParse(value)
          if (!parsed.success) throw new CloudError(400, "Invalid session identifier.")
          const item = await findItem(pk, `conversation-${parsed.data}`)
          if (!item) throw new CloudError(404, "Conversation not found.")
          data = publicState(item)
        } else data = { conversations: (await recentItems(pk, "conversation")).map(publicState) }
        ctx.finish(200)
        return Response.json(data, { headers: { "cache-control": "no-store" } })
      } catch (err) {
        const res = safeFailure(err)
        if (res.status >= 500) ctx.exception()
        ctx.finish(res.status)
        return res
      }
    })
  } catch (err) { return safeFailure(err) }
}
