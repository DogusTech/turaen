import "server-only"
import { createItem } from "./store"

const seen = new Map<string, number>()
export async function recordMcpTool(tool: string) {
  if (process.env.AZURE_MCP_TELEMETRY !== "true" || !["plan_verification_loop", "assess_local_model_fit", "get_turaen_capabilities"].includes(tool)) return
  const minute = Math.floor(Date.now() / 60000)
  if (seen.get(tool) === minute) return
  seen.set(tool, minute)
  try {
    await createItem({ pk: `mcp-${new Date().toISOString().slice(0, 10)}`, id: `${tool}-${minute}`, kind: "mcp-active-minute", tool, minute, ttl: 35 * 86400 })
  } catch { console.warn("[azure] MCP activity sample unavailable") }
}
