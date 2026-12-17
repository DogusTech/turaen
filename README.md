<p align="center">
  <h1 align="center">Turaen</h1>
  <p align="center"><strong>Local-First Autonomous AI Coding Workspace for Windows</strong></p>
  <p align="center">
    An autonomous engineering workspace designed to inspect repositories, generate and refactor production code, and execute native terminal workflows directly on your machine—combining local Ollama models with cloud APIs.
  </p>
</p>

<p align="center">
  <a href="https://turaen.com">Website</a> •
  <a href="#quick-start">Quick Start</a> •
  <a href="#key-features">Key Features</a> •
  <a href="#architecture--how-it-works">Architecture</a> •
  <a href="#cli-usage">CLI Usage</a> •
  <a href="#community--contributing">Contributing</a> •
  <a href="#license">License</a>
</p>

---

### Desktop workspace settings and voice

In the main workspace (`/mac-test`), press **Ctrl+,** for Settings or **Ctrl+K** for commands. New profiles start in Ultra Dark with Geist Sans at 110% zoom. Existing Light and System preferences are preserved. **Ctrl+=**, **Ctrl+-**, and **Ctrl+0** change or reset the scale. Desktop preferences are mirrored to the Electron profile; web preferences stay in the browser profile.

Open **Profile** below **Settings** to sign in, create an account, or return to Get Started as a guest. Members can open account settings or log out. Signing out clears session credentials, saved provider keys, and the cached subscription without removing local projects or workspace preferences.

For speech, configure `ELEVENLABS_API_KEY` on the Next.js server, then enable **Settings → Voice**. The key needs speech-to-text and text-to-speech access and sufficient credits. Voice-list access enables the dropdown; for a restricted key, enter an authorized voice ID instead. Click **Voice** to record and click the listening control again to transcribe and submit through the same approval flow as typed prompts. Automatic spoken replies and idle prompts are separate opt-ins. Audio and synthesis text go to ElevenLabs; production routes require an authenticated session. Local-only mode disables these routes and cloud inference. It is not an operating-system firewall for commands you run in a terminal.

**Hosted Ollama** is an explicit alternative, not a silent fallback. Choose **Azure Ollama** and submit a public task description (up to 2,000 characters). The hosted chat does not receive prior turns, workspace files, or attachments. Optional signed-in **Workspace → Share task outcomes and duration** records metadata only. Both features are disabled by local-only mode.

In **Night Shift → Encrypted Azure backup**, a signed-in desktop user can upload a workspace file manifest and optionally its tracked Git diff against HEAD. Encryption happens on the device. Save the backup ID and passphrase separately; recovery downloads decrypted JSON and never overwrites the workspace. Untracked file contents and a full repository checkout are not included.

## 🚀 Quick Start

Get up and running in **under 2 minutes** with your local repository:

```bash
# 1. Clone the repository
git clone [https://github.com/DogusTech/turaen.git](https://github.com/DogusTech/turaen.git)
cd turaen

# 2. Install dependencies & setup environment
pnpm install
cp .env.example .env.local

# 3. Launch the autonomous agent CLI
node bin/ideaai "Analyze my repo architecture and list optimization targets"

# Or run the desktop workspace:
pnpm run dev
```

### Web preview and local Ollama workspace turns

The public guides are `/docs/windows-quickstart` and `/docs/mcp`. `/changelog` records dated source changes, not Store publication dates. The canonical plan comparison is `/#plans`; `/pricing` permanently redirects there.

For channel attribution, use campaign labels such as `?utm_source=glama&utm_medium=referral&utm_campaign=windows`. The latest tagged visit is retained in tab session storage. In the deployed project's Vercel Web Analytics Events view, inspect `signup_created` or `windows_store_click` by those three properties. Collection requires Web Analytics with custom events enabled and its script allowed in the browser. Events contain no email, UID or code. A Store click is not an install, and an anonymous signup event cannot be joined to an individual account.

The homepage's **Explore Live UI** opens `/preview`, a public, interactive sample file tree, editor, diff and terminal transcript. It never starts inference, runs commands or accesses the visitor's files. **Download for Windows** opens the official Store listing.

The main workspace shows live activity for local and cloud tool runs. Numbered rows report observed reads, searches, writes and commands, with file previews, changed-line counts and process exit codes when available. “Thinking” measures a model request; it does not reveal private reasoning. Activity stays in memory for the session, separate from model prompts and metrics. File-type artwork is served locally from Devicon v2.17.0 (MIT).

The Electron workspace gives every local Ollama model the same bounded path/symbol outline first, then plain, unnumbered slices. Native calls, JSON and supported XML tags enter the same single-action validation and approval path; reasoning prefixes are not executed. JavaScript and TypeScript outlines use the bundled Babel parser; other text formats support literal search and anchored reads. Edits must uniquely match whole lines within the last read slice. Two mismatches unlock replacement of that slice, not the whole file. A turn allows four corrections and never treats a model's assertion as a test result.

For exploratory questions, the compact agent can search and read the workspace, but cannot edit files or run commands. It answers without opening an implementation plan. Failed reads are remembered for the current task: instead of reissuing the same call, the model gets a hint to check the workspace outline or search by filename. If a symbol or anchor is missing, the agent sees a bounded identifier match or the opening lines, labeled as a preview. It must read a confirmed slice before editing.

Repeating a successful read reuses the task's snapshot, including when the model requests its exact 1-based line range. Writes still check the on-disk source before applying. If a read-only turn runs out of steps or corrections, it returns the workspace paths, search hits, and excerpts it actually observed and identifies what remains unverified.

Compact inference uses loopback Ollama, temperature 0.1, and up to 8,192 context tokens (lower for smaller model/configuration limits; 2,048 when unknown). App-launched daemons request f16 KV cache; already-running daemons keep their settings. The desktop checks workspace folder grants and prompts for edits and commands in Manual Review. Existing profiles may need to reselect a folder once. In strict local-only mode the compact agent does not launch subprocesses because they are not network-isolated.

Run the offline fixtures with `node --import tsx --test tests/minimal-local-agent.test.ts`. These validate the tool protocol and filesystem behavior, not model quality.

[Founder feedback check-ins: rollout, dry run and unsubscribe handling](docs/feedback-checkin.md).

### Windows desktop retry demo

From the project root, run `npm run demo:desktop` with port 3000 free.
The launcher opens Electron on a loopback-only development server and creates
a fresh retry-handler project in the main **Welcome to Turaen** workspace.
Select **GPT-6.2 Astra** in the composer, then click **Fix a bug**. In
Manual Review, approve the test command, patch and verification when prompted.
You can also select a different project and type your own prompt.

The live repair uses the `gpt-6.2-astra` deployment. Configure
`AZURE_OPENAI_RESPONSES_ENDPOINT` and `AZURE_FOUNDRY_API_KEY` in `.env.local`
on this machine. Restart Electron after changing these settings. Local
development selects Astra when configured. The conversation shows its public
action updates, terminal output, file edits and test exit status. Close the
window and rerun the launcher for a fresh workspace.

### Record the launch trailer

Run `npm run record:trailer` on Windows with the desktop demo prerequisites and
FFmpeg with `libx264` on PATH (or set `FFMPEG_PATH`; `imageio-ffmpeg` is also
supported). It can reuse this checkout's local dev server. A separate Electron
profile and disposable Retry handler project keep your current chat untouched.
The recorder captures only the app window, approves only the fixture's exact
edit and test command, and requires the live failed/passed cards, completed
plan and a second on-disk test run before export. Camera motion and titles are
composited at 60 fps; model wait times are edited down. A successful run
replaces `trailer-turaen.mp4` with a 1920×1080 H.264 video ready for upload.

### Public MCP service

The [standalone MCP server](packages/turaen-mcp/README.md) provides verification
plans, local-model fit assessments, and desktop capability metadata over
Streamable HTTP. It does not need desktop credentials or access to local files.
