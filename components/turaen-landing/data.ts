/**
 * Single source of truth for the Turaen landing page copy, links and the
 * interactive demo datasets. Keeping it here means the page and every visual
 * component read from one place, so no placeholder company names or foreign
 * template links can sneak in.
 */

export const STORE_URL =
  "https://apps.microsoft.com/store/detail/9P9SFWQGBSK7?cid=DevShareMCLPCS"

/** Conversion + navigation targets. */
export const ROUTES = {
  preview: "/preview",
  webApp: "/mac-test",
  signIn: "/signin",
  register: "/signup",
  getStarted: "/get-started",
  support: "/support",
  docs: "/docs",
  security: "/security",
  privacyPolicy: "/privacy-policy",
  terms: "/terms-of-service",
} as const

/** Official corporate identity — single source of truth for legal/enrichment. */
export const COMPANY = {
  legalName: "Aeternexus, Inc.",
  address: "131 Continental Dr, Suite 305, Newark, DE, United States, 19713",
  supportEmail: "support@turaen.com",
  copyright: "© 2026 Aeternexus, Inc. All rights reserved.",
} as const

export const NAV_LINKS = [
  { label: "Features", href: "#features" },
  { label: "Local & Cloud", href: "#architecture" },
  { label: "Workflow", href: "#workflow" },
  { label: "FAQ", href: "#faq" },
] as const

export type ModelMode = "local" | "cloud"

/** The hero model toggle: local open models vs. overnight cloud. */
export type ModelOption = {
  id: ModelMode
  /** Short label for the segmented control. */
  label: string
  /** Full label used in the composer hint line. */
  fullLabel: string
  detail: string
  hint: string
}

export const MODEL_OPTIONS: ModelOption[] = [
  {
    id: "local",
    label: "Local",
    fullLabel: "Local (Ollama — Zero Egress)",
    detail: "qwen2.5-coder:14b",
    hint: "Runs on your machine · zero egress",
  },
  {
    id: "cloud",
    label: "Overnight Cloud",
    fullLabel: "Overnight Cloud",
    detail: "turaen-sonnet",
    hint: "Hands off when you close the lid · opens a PR by morning",
  },
]

/** Deterministic per-mode terminal output for the hero showcase. */
export type TermLine = { text: string; tone?: "muted" | "ok" | "accent" }

export const TERMINAL_BY_MODE: Record<ModelMode, TermLine[]> = {
  local: [
    { text: "$ turaen run --task 'fix failing auth test'", tone: "accent" },
    { text: "resolving workspace ./app  ·  1,284 files indexed", tone: "muted" },
    { text: "model: qwen2.5-coder:14b  (ollama · localhost)", tone: "muted" },
    { text: "\u2713 inspected 6 files, read 2 tests", tone: "ok" },
    { text: "\u2713 applied 2 edits to src/auth/session.ts", tone: "ok" },
    { text: "running: pnpm vitest run src/auth", tone: "muted" },
    { text: "  tests 14 passed  ·  0 failed  ·  312ms", tone: "ok" },
    { text: "done in 21.4s  ·  nothing left the device", tone: "ok" },
  ],
  cloud: [
    { text: "$ turaen run --task 'fix failing auth test' --model cloud", tone: "accent" },
    { text: "handoff queued  ·  control plane eu-west-1", tone: "muted" },
    { text: "model: turaen-sonnet  (xhigh reasoning)", tone: "muted" },
    { text: "\u2713 inspected 6 files across 2 commits", tone: "ok" },
    { text: "\u2713 drafted patch, opened branch fix/auth-session", tone: "ok" },
    { text: "running: pnpm vitest run src/auth", tone: "muted" },
    { text: "  tests 14 passed  ·  0 failed  ·  289ms", tone: "ok" },
    { text: "pushed PR #482  ·  ready for review", tone: "accent" },
  ],
}

/** The explainable diff shown in the hero + features bento. */
export type DiffToken = { t: string; c?: "kw" | "str" | "var" | "plain" }
export type DiffLine = { tokens: DiffToken[]; diff?: "old" | "new"; note?: string }

const kw = (t: string): DiffToken => ({ t, c: "kw" })
const va = (t: string): DiffToken => ({ t, c: "var" })
const tx = (t: string): DiffToken => ({ t, c: "plain" })

export const DIFF_LINES: DiffLine[] = [
  { tokens: [kw("export"), tx(" "), kw("async"), tx(" "), kw("function"), tx(" "), va("verifySession"), tx("(req: "), va("Request"), tx(") {")] },
  { diff: "old", tokens: [tx("  "), kw("if"), tx(" (req.cookies."), va("session"), tx(") ")], note: "Checked presence, not validity" },
  { diff: "new", tokens: [tx("  "), kw("const"), tx(" "), va("token"), tx(" = req.cookies."), va("session")], note: "Read the raw token first" },
  { diff: "new", tokens: [tx("  "), kw("if"), tx(" ("), kw("!"), va("token"), tx(") "), kw("return"), tx(" "), kw("null")], note: "Guard on a missing token" },
  { diff: "new", tokens: [tx("  "), kw("const"), tx(" "), va("claims"), tx(" = "), kw("await"), tx(" "), va("verifyJwt"), tx("("), va("token"), tx(", "), va("SECRET"), tx(")")], note: "Verify signature + expiry" },
  { diff: "new", tokens: [tx("  "), kw("return"), tx(" "), va("claims"), tx(".sub ? "), va("claims"), tx(" : "), kw("null")], note: "Return the subject id" },
  { tokens: [tx("}")] },
]

/** Prompt playground datasets. */
export type PromptStep = {
  label: string
  detail: string
  kind: "inspect" | "plan" | "edit" | "test" | "verify"
}

export type PromptChip = {
  id: string
  prompt: string
  model: ModelMode
  summary: string
  files: string[]
  steps: PromptStep[]
  diffStat: string
}

export const PROMPT_CHIPS: PromptChip[] = [
  {
    id: "auth",
    prompt: "Fix the failing auth test",
    model: "local",
    summary: "Reproduced the failure, hardened session verification and re-ran the suite.",
    files: ["src/auth/session.ts", "src/auth/session.test.ts"],
    steps: [
      { label: "Inspect", detail: "Read src/auth/session.test.ts + session.ts", kind: "inspect" },
      { label: "Plan", detail: "Verify signature and expiry before trusting claims", kind: "plan" },
      { label: "Edit", detail: "Patch verifySession to validate the JWT", kind: "edit" },
      { label: "Test", detail: "pnpm vitest run src/auth", kind: "test" },
      { label: "Verify", detail: "14 passed · 0 failed", kind: "verify" },
    ],
    diffStat: "+28 -6",
  },
  {
    id: "refactor",
    prompt: "Refactor the API route",
    model: "cloud",
    summary: "Split the handler into a validator, a service call and a typed response.",
    files: ["app/api/orders/route.ts", "lib/orders/service.ts"],
    steps: [
      { label: "Inspect", detail: "Trace app/api/orders/route.ts call graph", kind: "inspect" },
      { label: "Plan", detail: "Extract validation and service layers", kind: "plan" },
      { label: "Edit", detail: "Move business logic into lib/orders/service.ts", kind: "edit" },
      { label: "Test", detail: "pnpm vitest run app/api/orders", kind: "test" },
      { label: "Verify", detail: "types clean · 9 passed", kind: "verify" },
    ],
    diffStat: "+141 -98",
  },
  {
    id: "migration",
    prompt: "Run the overnight migration",
    model: "cloud",
    summary: "Queued a batched Postgres migration for the cloud control plane.",
    files: ["db/migrations/0042_users_locale.sql", "scripts/backfill.ts"],
    steps: [
      { label: "Inspect", detail: "Snapshot the schema + row estimates", kind: "inspect" },
      { label: "Plan", detail: "Batch in 5k chunks with a retry budget", kind: "plan" },
      { label: "Edit", detail: "Write the migration + a reversible down", kind: "edit" },
      { label: "Test", detail: "Run against a shadow database", kind: "test" },
      { label: "Verify", detail: "1.2M rows · checksum match", kind: "verify" },
    ],
    diffStat: "+63 -4",
  },
  {
    id: "webhook",
    prompt: "Add tests for the billing webhook",
    model: "local",
    summary: "Generated happy-path and signature-failure tests for the webhook.",
    files: ["app/api/stripe/webhook/route.ts", "tests/webhook.test.ts"],
    steps: [
      { label: "Inspect", detail: "Read the webhook handler + fixtures", kind: "inspect" },
      { label: "Plan", detail: "Cover signature, replay and happy path", kind: "plan" },
      { label: "Edit", detail: "Add tests/webhook.test.ts", kind: "edit" },
      { label: "Test", detail: "pnpm vitest run tests/webhook", kind: "test" },
      { label: "Verify", detail: "11 passed · 0 failed", kind: "verify" },
    ],
    diffStat: "+77 -2",
  },
]

/**
 * Interactive desktop-preview scenarios for the hero mock.
 *
 * Each scenario drives the whole preview canvas at once: the reasoning trace,
 * the file-activity badges, the live terminal transcript (per engine mode) and
 * the explainable code diff. Kept fully deterministic so the same click always
 * renders the same, verifiable output — never random placeholder text.
 */
export type PreviewActivity = { kind: "view" | "edit" | "run"; tag: string; label: string }

export type PreviewDiffLine = { tokens: DiffToken[]; diff?: "old" | "new"; note?: string }

export type PreviewScenario = {
  id: string
  /** Short chip label. */
  chip: string
  /** Full prompt sentence used in the reasoning row. */
  prompt: string
  /** Bolded fragment inside the prompt sentence. */
  emphasis?: string
  thoughts: string[]
  activity: PreviewActivity[]
  terminal: Record<ModelMode, TermLine[]>
  diff: { file: string; add: string; del: string; lines: PreviewDiffLine[] }
}

/** Reusable token helpers for the preview diffs. */
const pkw = (t: string): DiffToken => ({ t, c: "kw" })
const pva = (t: string): DiffToken => ({ t, c: "var" })
const ptx = (t: string): DiffToken => ({ t, c: "plain" })
const pst = (t: string): DiffToken => ({ t, c: "str" })

export const PREVIEW_SCENARIOS: PreviewScenario[] = [
  {
    id: "auth",
    chip: "Fix failing auth test",
    prompt: "Fix the failing auth test and verify the session path",
    emphasis: "verify the session path",
    thoughts: [
      "Reading src/auth/session.ts and the failing test to reproduce the failure.",
      "The signature check is skipped when a cookie exists but is invalid.",
      "Plan: verify the JWT, guard on a missing token, then re-run the suite.",
    ],
    activity: [
      { kind: "view", tag: "[VIEW]", label: "session.ts" },
      { kind: "edit", tag: "[EDIT]", label: "session.ts" },
      { kind: "run", tag: "[RUN]", label: "vitest" },
    ],
    terminal: {
      local: [
        { text: "$ turaen run --task 'fix failing auth test'", tone: "accent" },
        { text: "resolving workspace ./app  ·  1,284 files indexed", tone: "muted" },
        { text: "model: qwen2.5-coder:14b  (ollama · localhost)", tone: "muted" },
        { text: "\u2713 inspected 6 files, read 2 tests", tone: "ok" },
        { text: "\u2713 applied 2 edits to src/auth/session.ts", tone: "ok" },
        { text: "running: pnpm vitest run src/auth", tone: "muted" },
        { text: "  tests 14 passed  ·  0 failed  ·  312ms", tone: "ok" },
        { text: "done in 21.4s  ·  nothing left the device", tone: "ok" },
      ],
      cloud: [
        { text: "$ turaen run --task 'fix failing auth test' --overnight", tone: "accent" },
        { text: "handoff queued  ·  control plane eu-west-1", tone: "muted" },
        { text: "model: turaen-sonnet  (xhigh reasoning)", tone: "muted" },
        { text: "\u2713 inspected 6 files across 2 commits", tone: "ok" },
        { text: "\u2713 drafted patch, opened branch fix/auth-session", tone: "ok" },
        { text: "running: pnpm vitest run src/auth", tone: "muted" },
        { text: "  tests 14 passed  ·  0 failed  ·  289ms", tone: "ok" },
        { text: "pushed PR #482  ·  ready for review by morning", tone: "accent" },
      ],
    },
    diff: {
      file: "src/auth/session.ts",
      add: "+28",
      del: "-6",
      lines: [
        { tokens: [pkw("export"), ptx(" "), pkw("async"), ptx(" "), pkw("function"), ptx(" "), pva("verifySession"), ptx("(req: "), pva("Request"), ptx(") {")] },
        { diff: "old", tokens: [ptx("  "), pkw("if"), ptx(" (req.cookies."), pva("session"), ptx(") ")], note: "Checked presence, not validity" },
        { diff: "new", tokens: [ptx("  "), pkw("const"), ptx(" "), pva("token"), ptx(" = req.cookies."), pva("session")], note: "Read the raw token first" },
        { diff: "new", tokens: [ptx("  "), pkw("if"), ptx(" ("), pkw("!"), pva("token"), ptx(") "), pkw("return"), ptx(" "), pkw("null")], note: "Guard on a missing token" },
        { diff: "new", tokens: [ptx("  "), pkw("const"), ptx(" "), pva("claims"), ptx(" = "), pkw("await"), ptx(" "), pva("verifyJwt"), ptx("("), pva("token"), ptx(", "), pva("SECRET"), ptx(")")], note: "Verify signature + expiry" },
        { diff: "new", tokens: [ptx("  "), pkw("return"), ptx(" "), pva("claims"), ptx(".sub ? "), pva("claims"), ptx(" : "), pkw("null")], note: "Return the subject id" },
        { tokens: [ptx("}")] },
      ],
    },
  },
  {
    id: "refactor",
    chip: "Refactor API route",
    prompt: "Refactor the orders API route into a service layer",
    emphasis: "service layer",
    thoughts: [
      "Tracing app/api/orders/route.ts and its call sites.",
      "Validation and business logic are tangled in one 210-line handler.",
      "Plan: extract a validator, a service module and a typed response.",
    ],
    activity: [
      { kind: "view", tag: "[VIEW]", label: "route.ts" },
      { kind: "edit", tag: "[EDIT]", label: "service.ts" },
      { kind: "run", tag: "[RUN]", label: "tsc" },
    ],
    terminal: {
      local: [
        { text: "$ turaen run --task 'refactor orders API route'", tone: "accent" },
        { text: "model: qwen2.5-coder:14b  (ollama · localhost)", tone: "muted" },
        { text: "\u2713 traced 5 call sites, kept the public signature", tone: "ok" },
        { text: "\u2713 moved logic into lib/orders/service.ts", tone: "ok" },
        { text: "running: pnpm tsc --noEmit", tone: "muted" },
        { text: "  types clean  ·  0 errors", tone: "ok" },
        { text: "done in 34.1s  ·  zero egress", tone: "ok" },
      ],
      cloud: [
        { text: "$ turaen run --task 'refactor orders API route' --overnight", tone: "accent" },
        { text: "handoff queued  ·  control plane eu-west-1", tone: "muted" },
        { text: "model: turaen-sonnet  (xhigh reasoning)", tone: "muted" },
        { text: "\u2713 mapped the full dependency graph", tone: "ok" },
        { text: "\u2713 split into validator + service + handler", tone: "ok" },
        { text: "running: pnpm vitest run app/api/orders", tone: "muted" },
        { text: "  types clean  ·  9 passed", tone: "ok" },
        { text: "pushed PR #483  ·  ready for review by morning", tone: "accent" },
      ],
    },
    diff: {
      file: "app/api/orders/route.ts",
      add: "+141",
      del: "-98",
      lines: [
        { tokens: [pkw("export"), ptx(" "), pkw("async"), ptx(" "), pkw("function"), ptx(" "), pva("POST"), ptx("(req: "), pva("Request"), ptx(") {")] },
        { diff: "old", tokens: [ptx("  "), pkw("const"), ptx(" body = "), pkw("await"), ptx(" req."), pva("json"), ptx("()")], note: "Inline, untyped parse" },
        { diff: "new", tokens: [ptx("  "), pkw("const"), ptx(" input = "), pva("parseOrder"), ptx("("), pkw("await"), ptx(" req."), pva("json"), ptx("())")], note: "Validate through a schema" },
        { diff: "new", tokens: [ptx("  "), pkw("if"), ptx(" ("), pkw("!"), pva("input"), ptx(".ok) "), pkw("return"), ptx(" "), pva("badRequest"), ptx("("), pva("input"), ptx(".error)")], note: "Typed 400 response" },
        { diff: "new", tokens: [ptx("  "), pkw("const"), ptx(" order = "), pkw("await"), ptx(" "), pva("orderService"), ptx("."), pva("create"), ptx("("), pva("input"), ptx(".value)")], note: "Delegate to the service" },
        { diff: "new", tokens: [ptx("  "), pkw("return"), ptx(" "), pva("ok"), ptx("(order)")], note: "One clear return path" },
        { tokens: [ptx("}")] },
      ],
    },
  },
  {
    id: "migration",
    chip: "Queue overnight migration",
    prompt: "Queue the users.locale backfill as an overnight migration",
    emphasis: "overnight migration",
    thoughts: [
      "Snapshotting the schema and the current row estimates.",
      "1.2M rows: a single transaction would lock the table too long.",
      "Plan: batch in 5k chunks with a retry budget and a reversible down.",
    ],
    activity: [
      { kind: "view", tag: "[VIEW]", label: "schema.sql" },
      { kind: "edit", tag: "[EDIT]", label: "0042_*.sql" },
      { kind: "run", tag: "[RUN]", label: "shadow pg" },
    ],
    terminal: {
      local: [
        { text: "$ turaen run --task 'queue overnight migration'", tone: "accent" },
        { text: "model: qwen2.5-coder:14b  (ollama · localhost)", tone: "muted" },
        { text: "\u2713 wrote db/migrations/0042_users_locale.sql", tone: "ok" },
        { text: "\u2713 dry-run against a local shadow database", tone: "ok" },
        { text: "  1.2M rows batched in 5k chunks", tone: "muted" },
        { text: "queued for 02:00 local · nothing left the device", tone: "ok" },
      ],
      cloud: [
        { text: "$ turaen run --task 'queue overnight migration' --overnight", tone: "accent" },
        { text: "handoff queued  ·  deterministic runner eu-west-1", tone: "muted" },
        { text: "model: turaen-sonnet  (xhigh reasoning)", tone: "muted" },
        { text: "\u2713 migration + reversible down committed", tone: "ok" },
        { text: "\u2713 ran against a shadow database, checksum matched", tone: "ok" },
        { text: "will run at 02:00 UTC while you sleep", tone: "accent" },
        { text: "1.2M rows  ·  PR #484 opened on completion", tone: "ok" },
      ],
    },
    diff: {
      file: "db/migrations/0042_users_locale.sql",
      add: "+63",
      del: "-4",
      lines: [
        { tokens: [ptx("-- backfill users.locale from the request header")] },
        { diff: "old", tokens: [ptx("UPDATE users SET locale = "), pst("'en-US'"), ptx(";")], note: "One unbounded write" },
        { diff: "new", tokens: [ptx("UPDATE users SET locale = "), pst("'en-US'")], note: "Batch by primary key" },
        { diff: "new", tokens: [ptx("WHERE id > $1 AND id <= $2 LIMIT 5000;")], note: "5k rows per pass" },
        { diff: "new", tokens: [ptx("-- retry budget: 3  ·  reversible down included")], note: "Safe to roll back" },
        { tokens: [ptx("COMMIT;")] },
      ],
    },
  },
  {
    id: "webhook",
    chip: "Add billing webhook tests",
    prompt: "Add tests for the billing webhook signature path",
    emphasis: "signature path",
    thoughts: [
      "Reading the webhook handler and its existing fixtures.",
      "Signature, replay and the happy path are all uncovered.",
      "Plan: write tests/webhook.test.ts and re-run the suite.",
    ],
    activity: [
      { kind: "view", tag: "[VIEW]", label: "webhook/route.ts" },
      { kind: "edit", tag: "[EDIT]", label: "webhook.test.ts" },
      { kind: "run", tag: "[RUN]", label: "vitest" },
    ],
    terminal: {
      local: [
        { text: "$ turaen run --task 'add billing webhook tests'", tone: "accent" },
        { text: "model: qwen2.5-coder:14b  (ollama · localhost)", tone: "muted" },
        { text: "\u2713 added tests/webhook.test.ts (3 cases)", tone: "ok" },
        { text: "running: pnpm vitest run tests/webhook", tone: "muted" },
        { text: "  tests 11 passed  ·  0 failed  ·  198ms", tone: "ok" },
        { text: "done in 12.8s  ·  zero egress", tone: "ok" },
      ],
      cloud: [
        { text: "$ turaen run --task 'add billing webhook tests' --overnight", tone: "accent" },
        { text: "handoff queued  ·  control plane eu-west-1", tone: "muted" },
        { text: "model: turaen-sonnet  (xhigh reasoning)", tone: "muted" },
        { text: "\u2713 covered signature, replay + happy path", tone: "ok" },
        { text: "running: pnpm vitest run tests/webhook", tone: "muted" },
        { text: "  tests 11 passed  ·  0 failed", tone: "ok" },
        { text: "pushed PR #485  ·  ready for review by morning", tone: "accent" },
      ],
    },
    diff: {
      file: "tests/webhook.test.ts",
      add: "+77",
      del: "-2",
      lines: [
        { tokens: [pkw("describe"), ptx("("), pst("'billing webhook'"), ptx(", () => {")] },
        { diff: "old", tokens: [ptx("  "), pkw("it"), ptx("("), pst("'handles events'"), ptx(")")], note: "Only the happy path" },
        { diff: "new", tokens: [ptx("  "), pkw("it"), ptx("("), pst("'rejects a bad signature'"), ptx(", "), pkw("async"), ptx(" () => {")], note: "Tampered payload" },
        { diff: "new", tokens: [ptx("    "), pkw("const"), ptx(" res = "), pkw("await"), ptx(" "), pva("post"), ptx("("), pva("signed"), ptx("("), pst("'bad'"), ptx("))")], note: "Signature mismatch" },
        { diff: "new", tokens: [ptx("    "), pva("expect"), ptx("(res.status)."), pva("toBe"), ptx("(400)")], note: "Rejected with 400" },
        { diff: "new", tokens: [ptx("  });")], note: "Replay guarded" },
        { tokens: [ptx("})")] },
      ],
    },
  },
]

/** Bento feature grid. */
export const FEATURES = [
  {
    id: "loop",
    kicker: "Autonomous agent loop",
    title: "Inspect → Plan → Edit → Test → Verify",
    body: "Turaen runs a closed loop against your real repository — it reads code, drafts a plan, lands edits, runs your tests and verifies the result before it reports back.",
  },
  {
    id: "diffs",
    kicker: "Explainable diffs",
    title: "Every change, line by line",
    body: "A structural diff surfaces exactly what changed and why, with plain-language notes that serve senior velocity and junior clarity at the same time.",
  },
  {
    id: "models",
    kicker: "Multi-model flexibility",
    title: "Local open models, frontier cloud models",
    body: "Point Turaen at an Ollama model for private, zero-egress work, or promote a session to a frontier cloud model for heavier reasoning — per task, under your control.",
  },
  {
    id: "windows",
    kicker: "Native Windows app",
    title: "Built for Windows 11",
    body: "A native titlebar, a real PowerShell terminal and the turaen:// deep link. Install once from the Microsoft Store and it lives in your taskbar.",
  },
] as const

/** Local & cloud architecture bullets. */
export const ARCH_LOCAL = {
  tag: "Local mode",
  title: "Your machine, your code",
  points: [
    "Local open models via Ollama — no API key required to start.",
    "Real filesystem, Git branches and a live PowerShell terminal.",
    "Zero egress: nothing leaves the device while you work.",
    "Sub-second iterations on the hardware you already pay for.",
  ],
}

export const ARCH_CLOUD = {
  tag: "Overnight cloud mode",
  title: "Hand off when you close the lid",
  points: [
    "Eligible tasks continue on the cloud control plane while you sleep.",
    "Deterministic execution wired to the same inspect/test loop.",
    "Opens branches and pull requests so morning review is instant.",
    "Explicit approval gates before anything high-impact runs.",
  ],
}

export const FOOTER_LINKS = [
  { label: "Web Workspace", href: ROUTES.webApp },
  { label: "Sign In", href: ROUTES.signIn },
  { label: "Create Account", href: ROUTES.register },
  { label: "Support", href: ROUTES.support },
  { label: "Privacy Policy", href: ROUTES.privacyPolicy },
  { label: "Terms of Service", href: ROUTES.terms },
] as const

/**
 * High-signal FAQ + local-privacy answers. Rendered as scannable cards near the
 * bottom of the landing page and mirrored verbatim into the FAQPage JSON-LD so
 * the visible copy and the structured data can never drift apart.
 */
export const FAQ_ITEMS = [
  {
    question: "Is Turaen free to use locally?",
    answer:
      "Yes. Local usage with Ollama models is free and requires no account. You can launch the workspace, run local prompts and preview diffs immediately. Cloud features — overnight handoff, frontier cloud models and cross-device sync — are optional and require a free account.",
  },
  {
    question: "Does the local Ollama mode send my code anywhere?",
    answer:
      "No. In Local mode there is zero egress: your prompts, code and files never leave your device. Everything runs on your own hardware through a locally installed Ollama model. Cloud is strictly opt-in, per action.",
  },
  {
    question: "Which operating systems and models does Turaen support?",
    answer:
      "Turaen ships as a native Windows 11 application (MSIX) on the Microsoft Store, with a native titlebar, a real PowerShell terminal and the turaen:// deep link. It runs any Ollama model you have installed locally — for example qwen2.5-coder or llama3.3.",
  },
  {
    question: "What happens when I close my laptop?",
    answer:
      "Local execution stops when the computer is off, but eligible tasks can continue on the cloud control plane: Turaen opens a branch, runs the same inspect/test loop and pushes a pull request so your morning review is instant.",
  },
  {
    question: "Who builds Turaen?",
    answer:
      "Turaen is built by Aeternexus, Inc., a Delaware corporation focused on autonomous engineering tools for developers.",
  },
] as const
