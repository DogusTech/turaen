import { z } from "zod"

const id = z.string().min(1).max(256)
const image = z.string().refine(value => /^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/]+=*$/i.test(value) ||
  (URL.canParse(value) && (() => { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password })()))
const part = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("image_url"), image_url: z.object({ url: image }) }),
])
const message = z.object({
  role: z.enum(["user", "assistant", "system", "model", "tool"]),
  content: z.union([z.string(), z.array(part).min(1).max(64)]).nullish(),
  name: id.optional(), tool_call_id: id.optional(),
  tool_calls: z.array(z.object({ id, type: z.literal("function"),
    function: z.object({ name: id, arguments: z.string() }) })).max(64).optional(),
}).refine(m => m.content != null || (m.role === "assistant" && !!m.tool_calls?.length))

export const chatInput = z.object({
  model: z.string().trim().min(1).max(180), messages: z.array(message).min(1).max(200),
  sessionId: z.string().uuid().optional(), stream: z.boolean().optional(), workspaceActions: z.boolean().optional(),
  thinkingDepth: z.enum(["none", "low", "medium", "high", "extraHigh"]).optional(),
  reasoningEffort: z.enum(["low", "medium", "high"]).optional(),
})
