# Turaen

**Built by Aeternexus, Inc.** Turaen is a local-first Windows AI engineering workspace for Ollama. Open a repository, review a proposed edit, and check it in the terminal. Local use is free and requires no account. Optional cloud-managed Night Shift can run configured tasks away from your desktop.

[Microsoft Store](https://apps.microsoft.com/store/detail/9P9SFWQGBSK7?cid=DevShareMCLPCS) · [Browser preview](https://turaen.com/preview) · [Windows quickstart](https://turaen.com/docs/windows-quickstart) · [MCP setup](https://turaen.com/docs/mcp) · [Changelog](https://turaen.com/changelog)

## First local edit

1. Install Turaen from the Microsoft Store on Windows 10 or 11. Open the desktop app and choose a repository folder.
2. Start Ollama. Run `ollama list` in PowerShell to see your installed models. If you need a coding model, run `ollama pull qwen2.5-coder:3b`, then select it under **Local (Ollama)**.
3. Choose **Manual Review**. Ask for a small change in a file you know, such as correcting a typo in `README.md`. Inspect the proposed lines before approving the write.
4. For a Git repository, run `git diff --check` to check whitespace. For a code change, run the project's relevant test and inspect the exit status. Strict local-only mode blocks subprocesses in the compact agent; run the check yourself in PowerShell to keep that setting.

The [browser preview](https://turaen.com/preview) uses sample files and recorded example output. It does not access your repository or run commands. Choosing cloud inference in the desktop workspace sends request context to the selected provider. See the [security model](https://turaen.com/security) and [plan comparison](https://turaen.com/#plans).

## Run from source

From the repository root, with Node.js and npm installed:

```sh
npm ci --legacy-peer-deps
npm run dev
```

Open `http://localhost:3000`. For the Electron workspace on Windows, use `npm run dev:electron` **instead of** `npm run dev`; it starts the web server and desktop shell together and requires pnpm on `PATH`. Use `.env.example` as the reference for optional providers. Do not commit credentials.

| Area | Source |
| --- | --- |
| Web pages and HTTP endpoints | `app/` (Next.js App Router) |
| Shared interface and agent logic | `components/`, `lib/` |
| Windows desktop bridge | `main.js`, `preload.js` |
| Headless Night Shift worker | `nightshift-daemon.js` |
| Public MCP tools and local Inspector instructions | [packages/turaen-mcp](packages/turaen-mcp/README.md) |
| Cloud configuration and feedback check-ins | [Azure workloads](docs/azure-workloads.md), [feedback operations](docs/feedback-checkin.md) |

## Verify a change

```sh
npx tsc --noEmit
npm run build
node --import tsx --test "tests/*.test.ts" "tests/*.test.cjs"
npm run build:desktop-services
node tests/test-nightshift.js
node --import tsx scripts/audit-self-test.ts
node --import tsx scripts/pipeline-self-test.ts
```

For MCP, run `npm ci` and `npm test` in `packages/turaen-mcp` with Node 22 or newer. The retry fixture in `scripts/launch-demo` deliberately starts with a failing test so the desktop demo can show a repair.

## License

[MIT](LICENSE).
