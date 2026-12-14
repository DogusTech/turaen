# Turaen public MCP

A standalone Node.js service for **`https://mcp.turaen.com/mcp`**. It uses the official MCP SDK, requires no account or API key, and makes no model calls. Inputs are processed on the server, so **do not submit secrets or proprietary code**. The application does not log request bodies or persist snippets. No tool executes code, modifies files, accesses a desktop, or queues work.

| Tool | Example arguments | Result |
|---|---|---|
| `plan_verification_loop` | `{"description":"Retry-After is interpreted as milliseconds"}` | Ordered inspection, reproduction, patch and verification steps with the evidence to collect. `snippet` can replace or accompany `description`. |
| `assess_local_model_fit` | `{"task":"Fix a retry handler","files":2,"inputTokens":2400,"contextWindow":8192,"localOnly":true}` | Complexity, estimated token budget, and a 3B, 7B–8B, cloud/Night Shift, or split-local recommendation. This is a heuristic, not measured model reliability. |
| `get_turaen_capabilities` | `{}` | Windows capabilities, representative local/cloud models, and the official Microsoft Store installation URL. |

### Run and inspect

From this directory with Node 22+:

```sh
npm ci
npm test
npm start
```

In a second terminal run `npx @modelcontextprotocol/inspector`. Open its **local** UI using the URL printed by Inspector. Choose **Streamable HTTP**, enter `http://127.0.0.1:3001/mcp`, leave service authentication empty, and select **Connect → Tools → List Tools**. Call the examples above and inspect `structuredContent`. Inspector's own local proxy token is separate from service authentication. After deployment, repeat with the public HTTPS URL.

### Deploy with the Turaen web project on Vercel

The Next.js app rewrites `/mcp` internally to `app/api/mcp/route.ts`. It uses
this package's tool registry with the SDK's **stateless** Web Standard transport:
each POST is independent, GET opens a short-lived SSE stream (up to 20 seconds),
and DELETE is idempotent. It does not issue session IDs or require an external
MCP origin, sticky routing, model credentials, or database.

Both server variants accept `turaen.com`, `www.turaen.com`, and `mcp.turaen.com`
as production Host headers; other subdomains are not implicitly trusted.

Deploy the **web project root**, not this package, to the linked Vercel project.
Attach `mcp.turaen.com` in Project Settings → Domains, set the DNS records Vercel
specifies, and ensure Deployment Protection allows anonymous access on that
production domain. Configure a Vercel Firewall rate-limit rule for that host
and both `/mcp` and `/api/mcp` (120 requests/minute per IP). The handler also
applies a bounded, per-instance limit; that alone is not a global quota.

After a production deployment, run `node test/vercel-smoke.mjs https://mcp.turaen.com/mcp`
from this package, or run the same command without a URL against `next dev`
on port 3000. This verifies the *public path* with the official client rather
than using an HTTP status as a proxy for a successful tool call.

### Alternative: deploy the standalone service

Use one long-lived Node instance, not a stateless function. For example, on a Linux host with Docker and **host-installed Caddy**:

1. Point the DNS `A` record for `mcp.turaen.com` to the host (add `AAAA` only if IPv6 works). Allow inbound TCP 80/443. Do not expose the origin port publicly.
2. From this directory, build the image and run it on a dedicated bridge. Trust only that bridge's gateway for the host proxy:

   ```sh
   docker network create --subnet 172.30.51.0/24 --gateway 172.30.51.1 turaen-mcp-net
   docker build -t turaen-mcp:1 .
   docker run -d --name turaen-mcp --restart unless-stopped \
     --network turaen-mcp-net -p 127.0.0.1:3001:3001 \
     -e TRUSTED_PROXIES=172.30.51.1/32 turaen-mcp:1
   ```

   Choose an unused subnet; adjust the trusted address to the immediate proxy your platform actually uses. Without Docker, `npm ci && npm run build && npm start` binds to loopback by default; set `TRUSTED_PROXIES=loopback` when Caddy connects over loopback.
3. Configure Caddy, validate and reload it:

   ```caddyfile
   mcp.turaen.com {
       reverse_proxy 127.0.0.1:3001 {
           flush_interval -1
       }
   }
   ```

   Caddy terminates TLS and preserves the public Host. Ensure the edge **overwrites untrusted forwarding headers**, does not cache `/mcp`, and supports long-lived SSE. Never trust all proxy addresses. Check `https://mcp.turaen.com/healthz`, then test the full handshake and a tool call with Inspector.
4. In Claude, Cursor or Cline, add a **remote Streamable HTTP** server with URL `https://mcp.turaen.com/mcp`, no credentials. Use the same URL for a Product Hunt MCP directory submission. Deployment does not register a directory listing.

### Standalone transport and limits

`POST /mcp` initializes a session or exchanges JSON-RPC messages. The client returns `Mcp-Session-Id` on subsequent requests; `GET /mcp` opens the session’s SSE stream and `DELETE /mcp` closes it. `OPTIONS` handles CORS preflight. The service allows credential-free HTTPS browser origins and loopback HTTP (local Inspector); native clients need no Origin header.

The service limits `/mcp` to 120 requests/minute per IP, JSON bodies to 64 KiB, sessions to 12 per IP and 512 total. Idle sessions are reaped after about 15 minutes; expired or restarted sessions return 404 and must reinitialize. Listen address and port are configurable with `HOST` and `PORT`. Keep **one replica**: sessions, SSE streams and rate counters live in process. Multi-replica operation needs session affinity and a shared rate limiter. No event replay is advertised.
