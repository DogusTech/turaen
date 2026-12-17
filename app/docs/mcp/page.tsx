import { Guide } from "@/components/site/guide"
import { CopySnippet } from "@/components/site/copy-snippet"
import { discoveryMetadata } from "@/lib/discovery-pages"

export const metadata = discoveryMetadata("mcp")
const endpoint = "https://turaen.com/mcp"

export default function McpGuide() {
  return <Guide page="mcp">
    <section><h2>Connect a remote client</h2><p>Choose Streamable HTTP and enter <code>{endpoint}</code>. Leave service authentication empty. For Cursor, add this entry to the servers in your MCP configuration:</p>
      <CopySnippet label="configuration" text={JSON.stringify({ mcpServers: { turaen: { url: endpoint } } }, null, 2)} />
      <p>The service processes inputs on the server. Do not send secrets or private source. The tools make no model calls, run no commands and cannot access your desktop.</p></section>
    <section><h2>Try a verification plan</h2><p>Run <code>npx @modelcontextprotocol/inspector</code>, open the local URL it prints and connect to the HTTPS endpoint above. Inspector's local proxy token is separate from service authentication.</p>
      <p>Under Tools, select List Tools. Call <code>plan_verification_loop</code> with these arguments:</p>
      <CopySnippet label="arguments" text={'{\n  "description": "Retry-After is interpreted as milliseconds"\n}'} />
      <p>Inspect <code>structuredContent</code> for ordered steps and evidence to collect. This is a plan for reproducing and checking the bug, not a claim that a patch passed.</p></section>
    <section><h2>Choose the right tool</h2><p><code>assess_local_model_fit</code> estimates a token budget from your task, file count and context window. Its recommendation is a heuristic, not a benchmark.</p>
      <p>Call <code>get_turaen_capabilities</code> with <code>{"{}"}</code> for desktop capabilities and the Store URL. For a directory reference, see the <a href="https://glama.ai/mcp/connectors/com.turaen/turaen">Glama connector</a>.</p></section>
  </Guide>
}
