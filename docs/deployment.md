# Turaen deployment reference

The web app builds from the repository root with `npm run build`. `next.config.mjs` defines the standalone output, compatibility redirects, Firebase auth proxy and `/mcp` rewrite. The Node service in `packages/turaen-mcp` is an alternative to serving MCP from the web app; it is not a prerequisite.

- Use the tracked `.env.example` for configuration names. Supply secrets through the deployment environment, never through committed files.
- See [Azure workloads](azure-workloads.md) for cloud permissions, endpoints and verification, and [feedback check-ins](feedback-checkin.md) for the separate scheduled email workflow. `vercel.json` declares the web cron routes.
- See the [MCP README](../packages/turaen-mcp/README.md) for its local fixture suite and protocol smoke test.

For anonymous channel attribution, the existing Vercel Web Analytics integration records `signup_created` and `windows_store_click`. With custom events enabled, inspect their `utm_source`, `utm_medium` and `utm_campaign` properties. A Store click is not an install; these events do not identify individual accounts.
