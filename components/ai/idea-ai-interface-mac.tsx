"use client"

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { AntigravityMarkdown } from "./antigravity-markdown"
import { AgentBridge, type WorkspaceEntry } from "@/app/utils/agent-bridge"
import { onAuthStateChanged } from "firebase/auth"
import { auth } from "@/lib/firebase"
import { logout } from "@/lib/api/auth"
import { SettingsModal } from "./settings-modal"
import { SkillsModal } from "./skills-modal"
import { FeedbackModal } from "./feedback-modal"
import { IntegratedTerminalPanel } from "./integrated-terminal-panel"
import { runAstraWorkspace } from "@/lib/astra-workspace"
import { observe, mergeEvent, type EmitActivity } from "@/lib/workspace-activity"
import { WorkspaceActivity, type ActivityTurn } from "./workspace-activity"
import { lineCounts } from "@/lib/autonomous/line-counts"
import { MINIMAL, runMinimalAgent } from "@/lib/minimal-local-agent"
import { localModelsBridge, type InstalledOllamaModel } from "@/app/utils/local-models-bridge"
import { BookOpenText, Check, CheckCircle2, Code2, FolderOpen, GitBranch as GitBranchIcon, History, MessageSquare, Moon, Plus, Settings2, Sparkles, Wrench, FileText, GitPullRequest, TestTube2, Eraser, Hand, ShieldCheck, ShieldAlert, ThumbsUp, ThumbsDown, Clipboard, Search, Pencil, BriefcaseBusiness } from "lucide-react"
import {Mic} from "lucide-react"
import {workspaceCloudRequest} from "@/lib/azure-workspace-client"
import { DesktopTitlebar } from "./desktop-titlebar"
import { ProviderModelPicker, type ModelChoice } from "./provider-model-picker"
import { WorkspaceInspector, type PlanStep, type WorkspaceChange } from "./workspace-inspector"
import { NightShiftPanel } from "./night-shift-panel"
import { TuraenLogo } from "@/components/brand/turaen-logo"
import { CommandPalette } from "./command-palette"
import { UpgradeModal } from "./upgrade-modal"
import { canAttachFiles, FREE_MONTHLY_QUOTA_UNITS, getPlanState, hasUnlimitedQuota, isLocalDevEntitlementActive, isPro, nextPlanName, requiresProForModel, requiresProForSlashCommand, requestQuotaCost, savePlanState, type PlanState } from "@/lib/plan-entitlements"
import { LOCAL_OLLAMA_LARGE_NUM_CTX, LOCAL_OLLAMA_NUM_CTX, packLocalConversation, truncateLocalText } from "@/lib/local-context"
import { formatAgentReplyForChat, planActiveIndex, sanitizeAgentChatContent, toAgentModelReply, type AgentModelReply, type ParsedAgentReply } from "@/lib/agent-reply"
import { stripToolXml } from "@/lib/agent-tools"
import { analyzePromptReadiness, refinePromptForExecution, SAFE_VERIFICATION_COMMANDS, type PromptReadiness } from "@/lib/prompt-guard"
import { getModelCapabilityProfile, isCompactModel, type ModelCapabilityProfile } from "@/lib/model-capabilities"
import {
  ALLOWED_CLOUD_MODEL,
  ALLOWED_CLOUD_MODEL_LABEL,
  AZURE_FOUNDRY_PARAMETER_COUNT,
  AZURE_RESPONSES_MODEL,
  AZURE_RESPONSES_MODEL_LABEL,
  isAstraModel,
  isAzureFoundryModel,
} from "@/lib/model-capabilities"
import { buildRepoMap, renderRepoMapSection, type RepoMap } from "@/lib/repo-map"
import { getContextBudget, packConversationByTier, type ContextBudget } from "@/lib/context-budget"
import { sanitizeToolMessageOrder } from "@/lib/tool-message-sanitizer"
import { migrateLegacyStorage, readStorage, removeStorage, writeStorage } from "@/lib/storage-keys"
import { persistJsonSafe, sanitizeChatMessagesForStorage, setItemSafe } from "@/lib/chat-persistence"
import { replaceAcrossLineEndings } from "@/lib/line-endings"

import { GPU_MODEL_LABEL, GPU_PRIVACY_BADGE, GPU_PROVIDER_KEY } from "@/lib/gpu-metering"
import { runVerificationGate, detectVerificationCommand, MAX_REPAIR_PASSES, type VerificationGateResult } from "@/lib/verification-gate"
import { createTaskCheckpoint, loadTaskCheckpoint, saveTaskCheckpoint, clearTaskCheckpoint, type TaskCheckpoint, type TaskStep, finalizeCheckpoint } from "@/lib/task-state"
import { startTrajectoryRun, appendTrajectoryStep, finalizeTrajectoryRun, estimateTokens as estimateTrajectoryTokens } from "@/lib/trajectory-logger"
import { noMatchError, invalidPatchError, type ToolError } from "@/lib/agent-tools"
import { startStripeCheckout } from "@/lib/stripe-billing"
import { GetStartedGate } from "./get-started-gate"
import { DEFAULT_THINKING_DEPTH, applyThinkingDepthToMessages, normalizeThinkingDepth, thinkingDepthMaxTokens, type ThinkingDepth } from "@/lib/thinking-depth"
import { WorkspaceSettingsProvider, useWorkspaceSettings, stepZoom, workspaceBridge } from "./workspace-settings"
import {useWorkspaceVoice} from "./use-workspace-voice"

// ==========================================
// BESPOKE MINIMALIST SVG ICONS
// ==========================================

const IdeaAILogo = ({ className = "w-6 h-6" }: { className?: string }) => <TuraenLogo className={className} />

const PlusIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M12 5v14M5 12h14" />
  </svg>
)

const ArrowUpIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <line x1="12" x2="12" y1="19" y2="5" />
    <polyline points="5 12 12 5 19 12" />
  </svg>
)

const TerminalIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <polyline points="4 17 10 11 4 5" />
    <line x1="12" x2="20" y1="19" y2="19" />
  </svg>
)

/** Stop/cancel glyph shown on the send control while a turn is active. */
const StopCircleIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <circle cx="12" cy="12" r="9" />
    <rect x="9" y="9" width="6" height="6" rx="1" fill="currentColor" stroke="none" />
  </svg>
)

type Project = {
  id: string
  name: string
  files: string[]
  time: string
}

type ChatImageAttachment = {
  /** `data:image/...;base64,...` preview/source used by the vision payload. */
  dataUrl: string
  /** Original file name when known, for the thumbnail tooltip/alt text. */
  name?: string
}

type ChatMessage = {
  id: string
  role: string
  content: string
  model?: string
  durationSeconds?: number
  tokensPerSecond?: number
  /** Thinking depth used for a user turn; drives the per-turn quota cost. */
  thinkingDepth?: string
  /** Quota units this user turn actually consumed (recorded at send time). */
  quotaCost?: number
  /** Images attached to this turn; rendered inline and sent as vision parts. */
  attachments?: ChatImageAttachment[]
}

type FeedbackRating = "like" | "unlike"

type ChatSession = {
  id: string
  title: string
  messages: ChatMessage[]
  updatedAt: number
  workspacePath?: string
}

const APPROVAL_MANUAL = "Manual Review"
const APPROVAL_GUARD = "Smart Guard"
const APPROVAL_AUTONOMY = "Full Autonomy"

/** Keep legacy saved values working after the execution modes were renamed. */
function normalizeApprovalMode(value: string | null | undefined) {
  const normalized = String(value || "").trim().toLowerCase()
  if (["full auto", "turbo mode", "full autonomy"].includes(normalized)) return APPROVAL_AUTONOMY
  if (["auto-approve file edits", "auto approve file edits", "smart guard", "benim için onayla"].includes(normalized)) return APPROVAL_GUARD
  return APPROVAL_MANUAL
}

let messageIdCounter = 0

/**
 * Maps the composer's thinking depth onto the reasoning effort the `/api/chat`
 * route forwards to GPT-6.2 Astra (`low` | `medium` | `high`).
 *
 * `none` collapses onto `undefined` and `extraHigh` onto `high`; non-Astra
 * models ignore the field entirely, so this is always safe to send.
 */
function astraReasoningEffort(depth: ThinkingDepth): "low" | "medium" | "high" | undefined {
  switch (depth) {
    case "low":
      return "low"
    case "medium":
      return "medium"
    case "high":
    case "extraHigh":
      return "high"
    default:
      return undefined
  }
}

function createMessageId() {
  return `message-${Date.now()}-${messageIdCounter++}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Converts a stored chat message into an OpenAI-compatible multimodal message.
 *
 * Text-only turns keep a plain string `content` (unchanged behaviour). Turns
 * with attachments emit a content array so Azure AI Foundry and vision-capable
 * local models receive the actual pixels instead of a Markdown placeholder.
 */
function toModelMessage(message: ChatMessage): { role: string; content: string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }> } {
  const attachments = Array.isArray(message.attachments) ? message.attachments.filter((item) => item?.dataUrl) : []
  if (!attachments.length) return { role: message.role, content: message.content }
  const parts: Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }> = []
  if (message.content.trim()) parts.push({ type: "text", text: message.content })
  for (const attachment of attachments) parts.push({ type: "image_url", image_url: { url: attachment.dataUrl } })
  return { role: message.role, content: parts }
}

/** Maps a whole conversation into multimodal model messages. */
function toModelMessages(messages: ChatMessage[]) {
  return messages.map(toModelMessage)
}

/**
 * Bounds a whole session list before persistence: caps each session's messages
 * and keeps only the most recent sessions. Prevents an old session holding a
 * multi-megabyte tool dump from exhausting the `localStorage` budget.
 */
const MAX_PERSISTED_SESSIONS = 30
function sanitizeChatSessionsForStorage(sessions: ChatSession[]): ChatSession[] {
  return sessions.slice(0, MAX_PERSISTED_SESSIONS).map((session) => ({
    ...session,
    messages: sanitizeChatMessagesForStorage(session.messages as unknown as Array<{ content?: string; [key: string]: unknown }>) as unknown as ChatMessage[],
  }))
}

function normalizeMessages(messages: ChatMessage[]) {
  const seen = new Set<string>()
  const result: ChatMessage[] = []
  for (const message of messages) {
    // Empty assistant turns were written by an older streaming race.
    if (message.role === "assistant" && !String(message.content || "").trim()) continue
    const previous = result[result.length - 1]
    if (
      previous &&
      message.role === "assistant" &&
      previous.role === "assistant" &&
      previous.content === message.content
    ) continue
    const id = message.id && !seen.has(message.id) ? message.id : createMessageId()
    seen.add(id)
    result.push(id === message.id ? message : { ...message, id })
  }
  return result
}

type WorkspaceToolResult = {
  path: string
  content: string
  error?: ToolError
}

type AgentRunResult = {
  text: string
  applied: string[]
  phaseSummaries: string[]
  changes: WorkspaceChange[]
  /** Lightweight, UI-rendered tool activity entries (zero extra LLM tokens). */
  toolActivity: ToolActivityEntry[]
  reply?: ParsedAgentReply
  /** Set when the user asked for file/command actions but the model made no real tool calls. */
  noToolCallsExecuted?: boolean
  localOutcome?: "completed" | "failed" | "unverified"
}

type ToolActivityEntry = {
  type: "read" | "write" | "patch" | "command" | "verify"
  path?: string
  command?: string
  detail?: string
}

type WorkspaceMention = {
  path: string
  isDirectory: boolean
  content?: string
}

const slashCommands = [
  { command: "/fix", description: "Inspect and fix errors in the current workspace", icon: Wrench },
  { command: "/explain", description: "Explain selected files or architecture", icon: FileText },
  { command: "/test", description: "Generate and run unit tests", icon: TestTube2 },
  { command: "/commit", description: "Stage changes and create a Git commit", icon: Check },
  { command: "/pr", description: "Push branch and open a GitHub Pull Request", icon: GitPullRequest },
  { command: "/nightshift", description: "Queue current task into Night Shift", icon: Moon },
  { command: "/clear", description: "Clear current chat session", icon: Eraser },
]

const CHAT_HISTORY_KEY = "turaen_chat_history"
const CURRENT_CHAT_KEY = "turaen_current_chat"
const LAST_PROJECT_KEY = "turaen_last_active_project"
/** Session flag: the user explicitly chose to continue without signing in. */
const GUEST_MODE_KEY = "turaen_guest_mode"

function readStoredJson<T>(key: string, fallback: T): T {
  // Canonical `turaen_*` key first, migrating any legacy `ideaai_*` value forward.
  const value = readStorage(key)
  if (value === null) return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

function sessionTitle(messages: ChatMessage[]) {
  const firstUserMessage = messages.find((message) => message.role === "user")
  return firstUserMessage?.content?.trim().slice(0, 48) || "Current conversation"
}

function formatRelativeTimestamp(timestamp: number) {
  const diff = Date.now() - timestamp
  const minutes = Math.floor(diff / 60000)
  if (minutes < 60) return `${Math.max(1, minutes)}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d`
  const months = Math.floor(days / 30)
  return `${months}mo`
}

function makePlan(prompt: string): PlanStep[] {
  const lower = prompt.toLowerCase()
  const steps = [
    "Inspect the selected workspace and identify the files relevant to this request.",
    lower.includes("bug") || lower.includes("fix") ? "Trace the failure and confirm its cause." : "Choose a focused implementation approach.",
    lower.includes("test") || lower.includes("build") ? "Apply the changes and run the requested verification." : "Apply the changes and check the affected code paths.",
  ]
  return steps.map((title, index) => ({ id: `${Date.now()}-${index}`, title, state: index === 0 ? "running" : "pending" }))
}

function updatePlanProgress(steps: PlanStep[], activeIndex: number): PlanStep[] {
  const active = Math.max(0, Math.min(activeIndex, steps.length - 1))
  return steps.map((step, index) => ({
    ...step,
    state: index < active ? "completed" : index === active ? "running" : "pending",
  }))
}

const ATTACHED_FILE_CONTEXT_LIMIT = 4000

// Local models run with a fixed num_ctx. Keep the system prompt, project rules,
// workspace tree and tool output inside a predictable token budget so Ollama
// never answers with a context-length / token overflow error.
const LOCAL_AGENTS_RULES_TOKEN_BUDGET = 1800
const LOCAL_WORKSPACE_TREE_TOKEN_BUDGET = 1400
const LOCAL_USER_INTENT_TOKEN_BUDGET = 400
const LOCAL_TOOL_RESULT_CHAR_LIMIT = 3000
const LOCAL_TOOL_RESULTS_TOTAL_CHARS = 7000
const LOCAL_VERIFICATION_CHAR_LIMIT = 3000

// --- Hard guardrails (model-tier-aware) ---
const MAX_TURNS_PER_RUN_COMPACT = 10
const MAX_TURNS_PER_RUN_CAPABLE = 25
const WALL_CLOCK_TIMEOUT_MS = 180_000
const PER_ACTION_RETRY_CAP = 3
// Duplicate tool-call breaker: if the model keeps re-reading the same file range
// turn after turn it burns context and stalls. After this many consecutive
// all-duplicate turns the loop breaks and forces a final answer.
const DUPLICATE_TOOL_STREAK_LIMIT = 3
// Large-file chunk cap: a `read_file` without explicit bounds on a big file is
// auto-capped by the main process (first 350 lines + a paging footer) so it can
// never overflow the context window. The auto-window size is mirrored here so the
// duplicate guard can recognize the same auto-windowed read on a repeat.
const READ_FILE_AUTO_CHUNK_WINDOW = 350
const DUPLICATE_READ_MESSAGE = "Already inspected this exact file range earlier in this run. Do not re-read it; use the contents already in context (or request a specific unread line range) and proceed directly to your analysis or edits."

const AMERICAN_ENGLISH_INSTRUCTION = "Always respond in clear, concise American English unless the user explicitly requests another language."

function extractPrecisionWindow(content: string, intent: string, maxChars = 3500) {
  const source = String(content || "")
  if (source.length <= maxChars) return source
  const lines = source.split(/\r?\n/)
  const keywords = intent.toLowerCase().split(/[^a-z0-9_$-]+/).filter((token) => token.length >= 3).slice(0, 12)
  const anchors = lines.map((line, index) => {
    const lower = line.toLowerCase()
    const score = (keywords.filter((keyword) => lower.includes(keyword)).length * 3) + (/^(import|export|function|class|const|let|type|interface)\b/.test(line.trim()) ? 1 : 0)
    return { index, score }
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 8)
  const selected = new Set<number>()
  anchors.forEach(({ index }) => { for (let cursor = Math.max(0, index - 5); cursor <= Math.min(lines.length - 1, index + 8); cursor++) selected.add(cursor) })
  const focused = [...selected].sort((a, b) => a - b).map((index) => `${String(index + 1).padStart(4, " ")} | ${lines[index]}`).join("\n")
  return (focused || lines.slice(0, 70).map((line, index) => `${String(index + 1).padStart(4, " ")} | ${line}`).join("\n")).slice(0, maxChars)
}

function extractUserIntent(content: string) {
  return content
    .replace(/\[Workspace file:[^\]]+\][\s\S]*?(?=\n\[Workspace file:|$)/gi, "")
    .replace(/\[Attached file:[^\]]+\]/gi, "")
    .trim()
}

function focusAttachedFileContext(content: string, userIntent: string) {
  return content.replace(
    /\[Workspace file:\s*([^\]]+)\]([\s\S]*?)(?=\n\[Workspace file:|$)/gi,
    (_match, filePath: string, rawFile: string) => {
      const fileContent = rawFile.trim()
      const lines = fileContent.split(/\r?\n/)
      if (fileContent.length <= ATTACHED_FILE_CONTEXT_LIMIT && lines.length <= 250) {
        return `[Workspace file: ${filePath}]\n${fileContent}`
      }

      const queryTokens = userIntent
        .toLowerCase()
        .split(/[^a-z0-9_$-]+/i)
        .filter((token) => token.length >= 3)
      const isKeyLine = (line: string) =>
        /^\s*(import|export|from|const|let|var|type|interface|class|function|async function)\b/.test(line) ||
        /use(State|Reducer|Effect|Memo|Callback)|set[A-Z]\w*|reducer|initial(State|Data)|config|schema/i.test(line)
      const isRelevant = (line: string) => {
        const normalized = line.toLowerCase()
        return queryTokens.some((token) => normalized.includes(token))
      }

      const selected = new Set<number>()
      lines.forEach((line, index) => {
        if (isKeyLine(line) || isRelevant(line)) {
          for (let offset = -2; offset <= 2; offset += 1) {
            const target = index + offset
            if (target >= 0 && target < lines.length) selected.add(target)
          }
        }
      })

      const focusedLines = Array.from(selected)
        .sort((a, b) => a - b)
        .map((index) => `${index + 1}: ${lines[index]}`)
      let focused = focusedLines.join("\n")
      if (!focused) focused = lines.slice(0, 80).map((line, index) => `${index + 1}: ${line}`).join("\n")
      if (focused.length > ATTACHED_FILE_CONTEXT_LIMIT) {
        focused = `${focused.slice(0, ATTACHED_FILE_CONTEXT_LIMIT - 80)}\n… [context truncated]`
      }

      return `[Workspace file: ${filePath}]\n[Focused context from ${lines.length} lines; matching sections, imports, and state retained]\n${focused}`
    }
  )
}

function compactWorkspaceTree(entries: WorkspaceEntry[]) {
  return entries
    .filter((entry) => entry.path.split(/[\\/]/).length <= 3)
    .slice(0, 180)
    .map((entry) => `${entry.isDirectory ? "[DIR] " : "[FILE] "}${entry.path}`)
    .join("\n")
}

function shouldUseLocalFastPath(messages: ChatMessage[]) {
  const latest = [...messages].reverse().find((message) => message.role === "user")
  if (!latest) return false
  if (/\[(?:Workspace|Attached) file:/i.test(latest.content)) return false
  const intent = extractUserIntent(latest.content).trim()
  if (!intent || intent.length > 220) return false
  if (/@[^\s]+|(?:^|\s)\/\w+/.test(latest.content)) return false
  return !/\b(fix|edit|modify|change|create|write|delete|refactor|implement|debug|test|run|build|commit|pull request|file|code|repository|workspace|function|component|bug|error)\b/i.test(intent)
}

export function IdeaAIInterfaceMac() {
  return <WorkspaceSettingsProvider><MainWorkspace /></WorkspaceSettingsProvider>
}
function MainWorkspace() {
  const {settings, update} = useWorkspaceSettings()
  const latestSettings = useRef(settings)
  latestSettings.current = settings
  const [hasHydrated, setHasHydrated] = useState(false)
  const [projects, setProjects] = useState<Project[]>([])
  const [selectedProject, setSelectedProject] = useState<string | null>(null)
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [userName, setUserName] = useState<string | null>(null)
  /** True once Firebase reports a real (non-anonymous) signed-in user. */
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  /** True once the initial auth state is still resolving. */
  const [authLoading, setAuthLoading] = useState(true)
  /** Why the auth gate was opened (e.g. "run an AI task", "pay an invoice"). */
  const [authGateReason, setAuthGateReason] = useState<string | null>(null)
  /**
   * True when the user has explicitly chosen "continue without signing in" for
   * this session. While false and no real user is signed in (and local-dev
   * entitlement is off), the full-screen Get Started gate is the primary
   * surface, so the workspace is never shown to a fresh / logged-out visitor.
   */
  const [guestMode, setGuestMode] = useState(false)
  /**
   * When true, the main area shows the fresh welcome/landing view (greeting +
   * quick starters) instead of jumping straight into the last conversation.
   * A fresh app launch starts here; opening a session or sending a prompt
   * clears it, and "New Session" restores it.
   */
  const [freshWelcome, setFreshWelcome] = useState(true)
  /** Reveals the recent-sessions list from the welcome screen on demand. */
  const [showRecentSessions, setShowRecentSessions] = useState(false)
  /**
   * Prompt count for the current guest session. Guests may send exactly ONE
   * prompt; the second attempt is blocked and opens the Get Started gate.
   */
  const [guestPromptCount, setGuestPromptCount] = useState(0)
  /** Thinking depth passed with every request (None / Low / Medium / High). */
  const [thinkingDepth, setThinkingDepth] = useState<ThinkingDepth>(DEFAULT_THINKING_DEPTH)

  const [selectedModel, setSelectedModel] = useState("qwen2.5-coder:3b")
  const [installedLocalModels, setInstalledLocalModels] = useState<InstalledOllamaModel[]>([])

  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState("general")
  const [skillsModalOpen, setSkillsModalOpen] = useState(false)
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [upgradeReason, setUpgradeReason] = useState<string | null>(null)
  const [plan, setPlan] = useState<PlanState>({ tier: "free", devPreview: false })
  const [lastTelemetry, setLastTelemetry] = useState<{ seconds: number; tokPerSecond: number; hardware: string } | null>(null)
  const [startingOllama, setStartingOllama] = useState(false)
  const [upgradeSuccess, setUpgradeSuccess] = useState(false)
  const [activeBrand, setActiveBrand] = useState("Turaen")
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null)
  const [approvalMenuOpen, setApprovalMenuOpen] = useState(false)
  const approvalMode = settings.autonomy
  const [feedbackByMessage, setFeedbackByMessage] = useState<Record<string, FeedbackRating>>({})
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null)
  const [preFlightRisk, setPreFlightRisk] = useState<PromptReadiness | null>(null)
  const [preFlightPrompt, setPreFlightPrompt] = useState<string | null>(null)
  const [trajectoryRunId, setTrajectoryRunId] = useState<string | null>(null)
  const [taskCheckpoint, setTaskCheckpointState] = useState<TaskCheckpoint | null>(null)
  const [verdict, setVerdict] = useState<"passed" | "failed" | "blocked" | null>(null)
  const [installingOllama, setInstallingOllama] = useState(false)
  /** Pro Plan GPU quota + 2x-markup metered usage ledger for the Cloud GPU model. */
  const [gpuUsage, setGpuUsage] = useState<{
    remainingQuota: number | null
    remainingCredits: number
    usagePercent: number
    lastBilledAmount: number
    lastActiveSeconds: number
    /** Current draft (un-issued) invoice amount, in USD. */
    draftAmountUsd: number
    /** Earliest unpaid invoice, when a bill is due or overdue. */
    dueInvoice: { invoiceId: string; amountUsd: number; dueDate: string; status: "draft" | "open" | "paid" | "overdue" } | null
    /** True when Cloud GPU is paused because an invoice is overdue. */
    locked: boolean
    /** Served model reported by the self-hosted GPU (provenance). */
    servedModel: string | null
    /** Rented GPU type reported by the self-hosted GPU (provenance). */
    gpuType: string | null
    /** True when a self-hosted GPU endpoint is configured on the server. */
    configured: boolean
  }>({
    remainingQuota: null,
    remainingCredits: 0,
    usagePercent: 0,
    lastBilledAmount: 0,
    lastActiveSeconds: 0,
    draftAmountUsd: 0,
    dueInvoice: null,
    locked: false,
    servedModel: null,
    gpuType: null,
    configured: false,
  })
  const [gpuWaking, setGpuWaking] = useState(false)
  const [gpuPaying, setGpuPaying] = useState(false)
  const [gpuScaling, setGpuScaling] = useState(false)
  const [gpuBillingNotice, setGpuBillingNotice] = useState<string | null>(null)

  const [nightShiftOpen, setNightShiftOpen] = useState(false)
  const [terminalVisible, setTerminalVisible] = useState(false)
  const {shell: terminalShell, terminalFontSize} = settings
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [inspectorTab, setInspectorTab] = useState<"plan" | "changes">("plan")
  const [planSteps, setPlanSteps] = useState<PlanStep[]>([])
  const [workspaceChanges, setWorkspaceChanges] = useState<WorkspaceChange[]>([])
  const [pendingApproval, setPendingApproval] = useState<{ title: string; detail: string } | null>(null)
  const approvalResolverRef = useRef<((approved: boolean) => void) | null>(null)
  const [provider, setProvider] = useState("Local (Ollama)")
  const [gitBranch, setGitBranch] = useState("main")
  const [gitStatus, setGitStatus] = useState<any>(null)
  const [gitPullRequestUrl, setGitPullRequestUrl] = useState<string | null>(null)
  const [pastedImages, setPastedImages] = useState<ChatImageAttachment[]>([])
  const [attachedFiles, setAttachedFiles] = useState<string[]>([])
  const [workspaceMentions, setWorkspaceMentions] = useState<WorkspaceMention[]>([])
  const [workspaceEntries, setWorkspaceEntries] = useState<WorkspaceMention[]>([])
  const [mentionMode, setMentionMode] = useState<"mention" | "command" | null>(null)
  const [mentionQuery, setMentionQuery] = useState("")
  const [mentionIndex, setMentionIndex] = useState(0)
  const [editingProject, setEditingProject] = useState<Project | null>(null)
  const [draftProjectName, setDraftProjectName] = useState("")
  const [draftProjectFolders, setDraftProjectFolders] = useState<string[]>([])

  const folderInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const attachmentInputRef = useRef<HTMLInputElement>(null)
  const chatViewportRef = useRef<HTMLDivElement>(null)
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({})

  const [localInput, setLocalInput] = useState("")
  const [chatSessions, setChatSessions] = useState<ChatSession[]>([])
  const [activeChatId, setActiveChatId] = useState("")
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [status, setStatus] = useState<"ready" | "submitted" | "streaming" | "error">("ready")
  const [thinkingSeconds, setThinkingSeconds] = useState(0)
  // Deliberately outside chat messages: workspace telemetry is never sent to a model or synced.
  const [activity, setActivity] = useState<Record<string, ActivityTurn>>({})
  const activityEmitter = useRef<EmitActivity>(() => {})
  const [error, setError] = useState<Error | null>(null)

  const abortControllerRef = useRef<AbortController | null>(null)
  const thinkingStartedAtRef = useRef<number | null>(null)
  const localStreamBufferRef = useRef("")
  const localStreamFrameRef = useRef<number | null>(null)
  const localStreamMessageIdRef = useRef<string | null>(null)
  const localStreamClosedRef = useRef(true)
  const hideToolStreamRef = useRef(false)
  const activeRunIdRef = useRef(0)
  const inactivityTimerRef = useRef<number | null>(null)
  const hardTurnTimerRef = useRef<number | null>(null)
  const newlineRunRef = useRef(0)
  const lastScrolledMessageIdRef = useRef<string | null>(null)
  const prevStatusRef = useRef<"ready" | "submitted" | "streaming" | "error">("ready")
  /**
   * True while the chat viewport is pinned to the bottom. Auto-follow only runs
   * when this is true, so scrolling up mid-stream never fights the user; scrolling
   * back to the bottom re-arms it.
   */
  const stickToBottomRef = useRef(true)
  const activeProject = projects.find((project) => project.name === selectedProject)
  const workspaceRoot = activeProject?.files[0] || ""

  useEffect(() => {
    // Migrate every legacy `ideaai_*` key to its canonical `turaen_*` counterpart
    // once on boot, then read the approval mode from the canonical key.
    migrateLegacyStorage()
  }, [])

  useEffect(() => {
    if (!workspaceRoot) { setActiveBrand(selectedProject || "Turaen"); return }
    const folder = workspaceRoot.split(/[\\/]/).filter(Boolean).pop()
    setActiveBrand(folder || selectedProject || "Turaen")
  }, [workspaceRoot, selectedProject])

  useEffect(() => {
    const viewport = chatViewportRef.current
    if (!viewport || messages.length === 0) return
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
      if (visible) setActiveTurnId(visible.target.getAttribute("data-turn-id"))
    }, { root: viewport, threshold: [0.25, 0.6, 0.9] })
    Object.values(messageRefs.current).forEach((node) => { if (node) observer.observe(node) })
    return () => observer.disconnect()
  }, [messages.length])

  // Track whether the user is pinned to the bottom. While they are, new tokens
  // auto-follow; the moment they scroll up, auto-follow stops so the view is not
  // yanked away mid-read, and re-arms when they scroll back to the bottom.
  useEffect(() => {
    const viewport = chatViewportRef.current
    if (!viewport) return
    const BOTTOM_THRESHOLD_PX = 64
    const onScroll = () => {
      const distanceFromBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
      stickToBottomRef.current = distanceFromBottom <= BOTTOM_THRESHOLD_PX
    }
    viewport.addEventListener("scroll", onScroll, { passive: true })
    onScroll()
    return () => viewport.removeEventListener("scroll", onScroll)
  }, [messages.length > 0])

  const requestUpgrade = useCallback((reason: string) => {
    // Guest gate: purchasing a plan requires an authenticated account.
    if (!isAuthenticated && !plan.localEntitlement) {
      setAuthGateReason("upgrade to a paid plan")
      return
    }
    // Local development already has the highest tier with unlimited quotas.
    if (hasUnlimitedQuota(plan)) return
    setUpgradeReason(`Upgrade to ${nextPlanName(plan)}: ${reason}`)
  }, [plan, isAuthenticated])
  const updatePlan = useCallback((next: PlanState) => setPlan(next), [])

  /**
   * Opens the Get Started (Log In / Sign Up) gate for guest users. Returns true
   * when the caller should STOP and wait for authentication; false when the user
   * is already signed in (or the local-dev entitlement bypasses gating).
   */
  const requireAuth = useCallback((reason: string): boolean => {
    if (isAuthenticated || plan.localEntitlement) return false
    setAuthGateReason(reason)
    return true
  }, [isAuthenticated, plan.localEntitlement])

  /**
   * Just-in-time sign-in for cloud-dependent actions only.
   *
   * Local work — inspecting the workspace, running local Ollama tasks and
   * previewing diffs — never requires an account. Only actions that genuinely
   * need the cloud (Overnight Cloud handoff, frontier cloud models,
   * cross-device sync, saving cloud history, paid billing) call this, and it
   * opens the contextual Get Started gate with a reason that explains *why*.
   *
   * Returns true when the caller should STOP and wait for sign-in; false when
   * the action may proceed (already signed in, or a local-dev entitlement is
   * active so nothing is gated).
   */
  const requireCloudAuth = useCallback((reason: string): boolean => {
    if (isAuthenticated || plan.localEntitlement || isLocalDevEntitlementActive()) return false
    setAuthGateReason(reason)
    return true
  }, [isAuthenticated, plan.localEntitlement])

  /**
   * Guest prompt gate.
   *
   * Local-first onboarding means guests are NOT blocked from building: a guest
   * session runs local prompts freely. The old "one prompt then a wall" limit is
   * gone. We only track the count so the header pill can nudge a gentle,
   * non-intrusive sign-in prompt; execution always proceeds.
   *
   * Always returns false (never blocks a prompt).
   */
  const guardGuestPrompt = useCallback((): boolean => {
    if (isAuthenticated || plan.localEntitlement) return false
    setGuestPromptCount((count) => count + 1)
    return false
  }, [isAuthenticated, plan.localEntitlement])

  /**
   * Dismisses the gate and keeps the user in the local `Guest / Local Workspace`
   * session for this browser session. Called both by the explicit
   * "continue as guest" action and when a fresh visitor opens cloud-only UI.
   */
  const continueAsGuest = useCallback(() => {
    setAuthGateReason(null)
    setGuestMode(true)
    try { window.sessionStorage.setItem(GUEST_MODE_KEY, "1") } catch { /* storage unavailable */ }
  }, [])

  /** Marks the session authenticated after a successful gate sign-in. */
  const handleGateAuthenticated = useCallback((user: unknown) => {
    const account = user as { email?: string | null; displayName?: string | null }
    setUserEmail(account.email ?? null)
    setUserName(account.displayName || account.email?.split("@")[0] || "User")
    setIsAuthenticated(true)
    setAuthGateReason(null)
    // Signed-in users are never bound by the 1-prompt guest limit.
    setGuestPromptCount(0)
    setGuestMode(false)
    try { window.sessionStorage.removeItem(GUEST_MODE_KEY) } catch { /* storage unavailable */ }
  }, [])

  /**
   * Signs the user out completely: revokes the server session, clears the
   * Firebase user, drops the local `turaen_*` session flags and profile state,
   * then returns to the Get Started gate. The gate reappears immediately because
   * `isAuthenticated` flips to false and `guestMode` is reset.
   */
  const handleLogout = useCallback(async () => {
    // Stop any in-flight turn before tearing the session down.
    try {
      activeRunIdRef.current += 1
      abortControllerRef.current?.abort()
      void AgentBridge.abortLocalAI()
      void AgentBridge.abortCloudAI()
    } catch { /* nothing was running */ }
    try { await logout() } catch { /* server session may already be gone */ }
    try { const { signOut } = await import("firebase/auth"); await signOut(auth) } catch { /* offline sign-out */ }
    // Clear user-scoped state so a stale profile never lingers behind the gate.
    setUserEmail(null)
    setUserName(null)
    setIsAuthenticated(false)
    setGuestMode(false)
    setGuestPromptCount(0)
    setAuthGateReason(null)
    setPlan({ tier: "free", devPreview: false })
    try { window.sessionStorage.removeItem(GUEST_MODE_KEY) } catch { /* storage unavailable */ }
    try {
      // Remove known Turaen session/profile keys; keep workspace prefs (theme,
      // projects) that are not user-scoped.
      const USER_SCOPED_KEYS = [
        "turaen_api_key", "turaen_openai_api_key", "turaen_anthropic_api_key",
        "turaen_google_api_key", "turaen_openrouter_api_key", "turaen_plan_state",
      ]
      for (const key of USER_SCOPED_KEYS) removeStorage(key)
    } catch { /* storage unavailable */ }
    setIsSettingsOpen(false)
  }, [])

  useEffect(() => {
    let isMounted = true
    void getPlanState().then((state) => {
      if (isMounted) setPlan(state)
    })
    return () => { isMounted = false }
  }, [])
  useEffect(() => {
    let isMounted = true
    const params = new URLSearchParams(window.location.search)
    const isSuccess = params.get("checkout") === "success" || params.get("upgrade") === "success"
    const sessionId = params.get("session_id")
    if (!isSuccess || !sessionId) return
    void fetch(`/api/billing/confirm?session_id=${encodeURIComponent(sessionId)}`, { cache: "no-store" })
      .then((response) => response.json())
      .then(async (result) => {
        if (!result?.success) throw new Error(result?.error || "Payment confirmation failed.")
        const next = await savePlanState({ tier: "pro", devPreview: false })
        if (isMounted) {
          setPlan(next)
          setUpgradeSuccess(true)
        }
        window.history.replaceState({}, "", window.location.pathname)
      })
      .catch((confirmationError) => {
        if (isMounted) setError(new Error(confirmationError instanceof Error ? confirmationError.message : "Payment confirmation failed."))
      })
    return () => { isMounted = false }
  }, [])

  // Payment cancelled — return cleanly to the workspace/billing state without
  // resetting the session, and strip the Stripe query params from the URL.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get("upgrade") === "cancelled" || params.get("checkout") === "canceled") {
      setSettingsTab("provider-account")
      window.history.replaceState({}, "", window.location.pathname)
    }
  }, [])

  // Desktop entitlement refresh: when the Electron app regains focus (e.g. the
  // user returns from Stripe Checkout opened in their external browser), re-read
  // the plan so Pro unlocks without a manual reload.
  useEffect(() => {
    const bridge = (window as Window & { electronAPI?: { on?: (channel: string, cb: () => void) => () => void } }).electronAPI
    if (!bridge?.on) return
    let isMounted = true
    const unsubscribe = bridge.on("app:focus", () => {
      void getPlanState().then((state) => { if (isMounted) setPlan(state) })
      // Re-confirm a just-completed checkout session if one is still in the URL.
      const params = new URLSearchParams(window.location.search)
      const sessionId = params.get("session_id")
      if ((params.get("checkout") === "success" || params.get("upgrade") === "success") && sessionId) {
        void fetch(`/api/billing/confirm?session_id=${encodeURIComponent(sessionId)}`, { cache: "no-store" })
          .then(() => getPlanState())
          .then((state) => { if (isMounted) setPlan(state) })
          .catch(() => undefined)
      }
    })
    return () => { isMounted = false; try { unsubscribe?.() } catch { /* noop */ } }
  }, [])
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === ",") { event.preventDefault(); setSettingsTab("appearance"); setIsSettingsOpen(true) }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setCommandPaletteOpen(true) }
    }
    window.addEventListener("keydown", handleShortcut)
    return () => window.removeEventListener("keydown", handleShortcut)
  }, [])

  // --- Automatic local open-source model discovery ---
  const isMountedRef = useRef(true)
  useEffect(() => {
    isMountedRef.current = true
    return () => { isMountedRef.current = false }
  }, [])

  const scanLocalModels = useCallback(() => {
    if (!localModelsBridge.available()) return
    void localModelsBridge.list().then((result) => {
      if (!isMountedRef.current) return
      if (result?.success && Array.isArray(result.models)) {
        setInstalledLocalModels(result.models)
        if (result.models.length > 0 && provider === "Local (Ollama)" && latestSettings.current.defaultModel === "auto") {
          const match = result.models.find((m: InstalledOllamaModel) => m.name === selectedModel)
          if (!match) {
            setSelectedModel(result.models[0].name)
          }
        }
      }
    })
  }, [provider, selectedModel])

  useEffect(() => {
    scanLocalModels()
  }, [scanLocalModels])

  const selectLocalModel = (modelName: string) => {
    if (requiresProForModel("Local (Ollama)", modelName, plan)) { requestUpgrade("Models above 3B parameters are a Pro feature."); return }
    setProvider("Local (Ollama)")
    setSelectedModel(modelName)
    update({defaultModel: `Local (Ollama)::${modelName}`})
    setIsSettingsOpen(false)
    scanLocalModels()
  }

  const startOllama = async () => {
    setStartingOllama(true)
    const result = await localModelsBridge.ensureOllamaReady()
    setStartingOllama(false)
    if (result?.success) { setError(null); setStatus("ready"); scanLocalModels() }
    else setError(new Error(result?.error || "Could not start Ollama."))
  }

  const browseOllama = async () => {
    const result = await localModelsBridge.browseOllamaBinary()
    if (result?.success) { setError(null); setStatus("ready"); scanLocalModels() }
    else if (!result?.canceled) setError(new Error(result?.error || "Could not select the Ollama executable."))
  }

  const installOllama = async () => {
    setInstallingOllama(true)
    const result = await localModelsBridge.installOllama()
    setInstallingOllama(false)
    if (result?.success) { setError(null); setStatus("ready"); scanLocalModels() }
    else setError(new Error(result?.error || "Could not install Ollama."))
  }

  const retryOllama = () => { setError(null); setStatus("ready") }
  const pullOllamaModel = async () => {
    const result = await localModelsBridge.pull(selectedModel)
    if (result?.success) { setError(null); setStatus("ready"); scanLocalModels() }
    else setError(new Error(result?.error || `Could not pull ${selectedModel}.`))
  }

  const revertWorkspaceChange = async (change: WorkspaceChange) => {
    if (!workspaceRoot) return
    const result =
      change.before === null
        ? await AgentBridge.deleteFileInWorkspace(workspaceRoot, change.path)
        : await AgentBridge.writeFileInWorkspace(workspaceRoot, change.path, change.before)
    if (result.success) setWorkspaceChanges((current) => current.filter((item) => item.path !== change.path))
  }

  const acceptWorkspaceChange = (filePath: string) =>
    setWorkspaceChanges((current) => current.filter((item) => item.path !== filePath))

  const applyCodeToFile = async (code: string) => {
    const target = workspaceMentions[0]?.path || workspaceEntries.find((entry) => !entry.isDirectory)?.path
    if (!workspaceRoot || !target) { setLocalInput((current) => `${current}${current ? "\n\n" : ""}${code}`); textareaRef.current?.focus(); return }
    const previous = await AgentBridge.readFileInWorkspace(workspaceRoot, target, { snapshot: true })
    if (!previous.success) { setError(new Error(previous.error || "Could not read the selected file.")); return }
    const before = previous.content ?? ""
    const result = await AgentBridge.writeFileInWorkspace(workspaceRoot, target, code)
    if (result.success) setWorkspaceChanges((current) => [...current.filter(item => item.path !== target), { path: target, before, after: code, ...lineCounts(before, code) }])
  }

  const requestApproval = (title: string, detail: string) =>
    new Promise<boolean>((resolve) => {
      approvalResolverRef.current = resolve
      setPendingApproval({ title, detail })
      setInspectorOpen(true)
    })

  const resolveApproval = (approved: boolean) => {
    approvalResolverRef.current?.(approved)
    approvalResolverRef.current = null
    setPendingApproval(null)
  }

  const setExecutionMode = (mode: string) => {
    const normalized = normalizeApprovalMode(mode)
    update({autonomy: normalized})
    setApprovalMenuOpen(false)
  }

  const needsApproval = (kind: "file" | "command", detail: string) => {
    if (latestSettings.current.autonomy === APPROVAL_AUTONOMY) return false
    if (latestSettings.current.autonomy === APPROVAL_MANUAL) return true
    if (kind === "file") return false
    return !/^(git (status|diff --stat)|pwd|Get-Location)$/i.test(detail.trim())
  }

  const readImageAttachment = (file: File, onReady: (attachment: ChatImageAttachment) => void) => {
    const reader = new FileReader()
    reader.onload = () => {
      const image = new Image()
      image.onload = () => {
        const scale = Math.min(1, 1280 / Math.max(image.width, image.height))
        const canvas = document.createElement("canvas")
        canvas.width = Math.max(1, Math.round(image.width * scale))
        canvas.height = Math.max(1, Math.round(image.height * scale))
        canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height)
        onReady({ dataUrl: canvas.toDataURL("image/jpeg", 0.72), name: file.name })
      }
      image.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  }

  const handleImagePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const images = Array.from(event.clipboardData.items)
      .filter((item) => item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file))
    if (!images.length) return
    event.preventDefault()
    images.forEach((file) => readImageAttachment(file, (attachment) => {
      setPastedImages((previous) => [...previous, attachment])
    }))
  }

  const handleAttachmentChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    Array.from(event.target.files || []).forEach((file) => {
      if (!file.type.startsWith("image/")) {
        if (!canAttachFiles(workspaceMentions.length + attachedFiles.length + 1, plan)) { requestUpgrade("Free plans can attach up to 2 files per prompt."); return }
        setAttachedFiles((previous) => [...previous, file.name])
        return
      }
      readImageAttachment(file, (attachment) => {
        setPastedImages((previous) => [...previous, attachment])
      })
    })
    event.target.value = ""
  }

  /** Handles screenshots/photos dropped onto the composer. */
  const handleComposerDrop = (event: React.DragEvent<HTMLDivElement>) => {
    const files = Array.from(event.dataTransfer?.files || []).filter((file) => file.type.startsWith("image/"))
    if (!files.length) return
    event.preventDefault()
    files.forEach((file) => readImageAttachment(file, (attachment) => {
      setPastedImages((previous) => [...previous, attachment])
    }))
  }

  const runAgentWithTools = async (
    workspaceRoot: string,
    initialMessages: ChatMessage[],
    askModel: (conversation: any[]) => Promise<AgentModelReply>,
    contextWindowTokens: number = LOCAL_OLLAMA_NUM_CTX
  ): Promise<AgentRunResult> => {
    const emit = activityEmitter.current
    const requestModel = (conversation: any[]) => observe(emit, { kind: "thinking" }, () => askModel(conversation))
    const runCommand = (command: string) => observe(emit, { kind: "run", target: command },
      () => AgentBridge.runCommandInWorkspace(workspaceRoot, command), r => ({ success: r.success, exitCode: r.exitCode }))
    const verifyWorkspace = () => observe(emit, { kind: "run", target: "npx tsc --noEmit --pretty false" },
      () => runVerificationGate(workspaceRoot, "npx tsc --noEmit --pretty false", 0), r => ({ success: r.verdict === "passed", exitCode: r.exitCode ?? undefined }))
    const workspace = await observe(emit, { kind: "search", target: "Workspace files" }, () => AgentBridge.inspectWorkspace(workspaceRoot),
      r => ({ success: r.success, count: r.content?.filter(f => !f.isDirectory).length }))
    if (!workspace.success) throw new Error(workspace.error || "Workspace could not be inspected")
    setPlanSteps((current) => updatePlanProgress(current, 0))

    const entries = Array.isArray(workspace.content) ? workspace.content as WorkspaceEntry[] : []
    const inspectFile = (path: string) => observe(emit, { kind: "view", path }, () => AgentBridge.readFileInWorkspace(workspaceRoot, path), r => ({ success: r.success }))
    const agentsRules = await inspectFile("AGENTS.md")
    const fallbackAgents = agentsRules.success ? agentsRules : await AgentBridge.readFile("AGENTS.md")
    const tree = compactWorkspaceTree(entries)
    const latestUserMessage = [...initialMessages].reverse().find((message) => message.role === "user")
    const userIntent = latestUserMessage ? extractUserIntent(latestUserMessage.content) : ""
    const canAutoRun = (cmd: string) => latestSettings.current.autoVerify || !/\b(test|tsc|jest|vitest|pytest|verify|typecheck)\b/i.test(cmd) || /\b(test|verify|typecheck|tsc|check)\b/i.test(userIntent)
    const verificationCommand = "npx tsc --noEmit --pretty false"
    const approveVerification = async () => latestSettings.current.autoVerify && (!needsApproval("command",verificationCommand) || await requestApproval("Approve verification",verificationCommand))
    const modelCapability = getModelCapabilityProfile(selectedModel)
    const contextBudget = getContextBudget(modelCapability)
    const maxTurns = modelCapability.tier === "compact-8b" ? MAX_TURNS_PER_RUN_COMPACT : MAX_TURNS_PER_RUN_CAPABLE

    // --- Repository map (compact, injected at session start) ---
    const keyFiles = entries
      .filter((e) => !e.isDirectory && /\.(ts|tsx|js|jsx|json|md)$/i.test(e.path))
      .slice(0, 12)
    const contents: Record<string, string> = {}
    for (const f of keyFiles) {
      const read = await inspectFile(f.path)
      if (read.success) contents[f.path] = String(read.content || "")
    }
    const repoMap = buildRepoMap(entries, contents, [])
    const repoMapSection = renderRepoMapSection(repoMap)

    // --- Trajectory logging + task checkpoint ---
    const runId = `run-${Date.now()}`
    setTrajectoryRunId(runId)
    startTrajectoryRun(runId, workspaceRoot, userIntent, selectedModel, modelCapability.tier)
    const existingCheckpoint = loadTaskCheckpoint()
    const taskSteps: TaskStep[] = (existingCheckpoint?.steps || []).map((s) => ({ ...s, status: "pending", attempts: 0 }))
    const checkpoint = createTaskCheckpoint(
      workspaceRoot,
      selectedModel,
      modelCapability.tier,
      userIntent,
      taskSteps,
      "npx tsc --noEmit --pretty false",
    )
    setTaskCheckpointState(checkpoint)
    saveTaskCheckpoint(checkpoint)
    const preparedMessages = initialMessages.map((message) =>
      message.role === "user"
        ? { ...message, content: focusAttachedFileContext(message.content, userIntent) }
        : message
    )
    const isCompact = modelCapability.tier === "compact-8b"

    const tierRule = isCompact
      ? "SEQUENTIAL SINGLE-FILE: ONE file change per turn. Verify once at end with `npx tsc --noEmit`. Never pack multiple files."
      : "MULTI-FILE: Coordinate changes across multiple files, verifying each with `npx tsc --noEmit`."

    const compactRules = `RULES (compact-8b):
1. <read_file path="..." startLine="1" endLine="80" /> before editing an existing file.
2. Emit ONE <write_file> or <patch_file> per turn, then wait for result.
3. Verify with <run_command>npx tsc --noEmit --pretty false</run_command> after editing.
4. Never run git commit. Never claim a file changed without <write_file> or <patch_file>.`

    const capableRules = `STRICT RULES:
1. GROUNDED FIRST — Never guess paths/symbols/props. <read_file> before modifying.
2. NEW TYPES EXPLICIT — Define all fields of new types (e.g. VerificationSummary) inline, re-read before referencing elsewhere.
3. ${tierRule}
4. BE CONCRETE — Exact file paths, exported names, props. Clean light mode, hairline borders, no unrequested \`dark:\` classes.
5. SELF-CHECK — Confirm every import matches its type, every prop/state behavior implemented, \`npx tsc --noEmit\` passes with 0 errors.
6. VERIFICATION GATE — After file changes, run \`npx tsc --noEmit --pretty false\`. If it fails, read errors, repair, re-verify. Max ${MAX_REPAIR_PASSES} repair passes. TASK_BLOCKED if still failing.`

    // Shared execution loop that keeps every model grounded: inspect → plan →
    // surgically edit → verify. Injected into the system prompt so the agent
    // never edits blind, never over-writes, and never claims unverified success.
    const executionLoop = `EXECUTION LOOP (follow in order, every task):
1. INSPECT — List the relevant files and <read_file> the exact regions you will touch BEFORE writing anything. Read surrounding imports/usages so edits match existing conventions.
2. PLAN — State a short, concrete plan naming the exact files and the change per file. When native plan tools exist, emit plan_steps.
3. EDIT SURGICALLY — Prefer the smallest possible <patch_file> over a full <write_file>. Preserve surrounding style, indentation, and imports. Never reformat unrelated code.
4. VERIFY — Run \`npx tsc --noEmit --pretty false\`. If it fails, read the diagnostics, repair the precise file, and re-verify.
5. SUMMARIZE — End with a brief factual summary: files changed (with +additions/−deletions) and the verification exit code.`

    const systemPrompt = {
      role: "system",
      content: `You are Turaen, an autonomous coding agent acting directly on the user's real workspace on disk.
WORKSPACE ROOT: ${workspaceRoot}
${AMERICAN_ENGLISH_INSTRUCTION}
PROJECT BRAND: ${activeBrand}
HARD RULES:
- ACTION OVER CHAT — When asked to create, edit, refactor, or fix files, always modify the real files with the file tools. Never paste file contents, code blocks, or fake [MODIFY]/[NEW] summaries into chat.
- ZERO FAKE OUTPUT — Never simulate or guess command output, file contents, or tool results. Call the tool and wait for the real result.
- READ BEFORE WRITE — Always inspect the relevant files and check surrounding imports/usages before editing. Never edit a file you have not read.
- SURGICAL EDITS — Make the smallest correct change. Prefer targeted patches; preserve style and never touch unrelated code.
- VERIFY BEFORE DONE — Never claim completion until \`npx tsc --noEmit\` passes with 0 errors (or the requested check succeeds).
- MINIMALIST COMMUNICATION — Reply in the user's language with calm, concise, direct updates: 1-2 short sentences before tool calls, then a brief factual summary of the files actually changed. Never repeat yourself.

${latestSettings.current.autoVerify ? executionLoop : "Automatic verification is off. Do not run tests or type checks unless explicitly requested. Report unverified changes as unverified."}

${isCompact ? compactRules : capableRules}

${repoMapSection}

USER INTENT:
${truncateLocalText(userIntent || "Follow the user's latest request exactly.", LOCAL_USER_INTENT_TOKEN_BUDGET)}

MODEL: ${modelCapability.label} (${modelCapability.tier}). Max files/turn: ${modelCapability.maxFilesPerStep}. Max turns: ${maxTurns}. Instruction style: ${modelCapability.instructionStyle}.

Available tools. When native function calling is available, call the tools by name (read_file, write_file, edit_file, list_files, run_command) with JSON arguments. Otherwise emit the equivalent XML tags below with raw newlines (no JSON-escaped \\n loops):
<read_file path="relative/path" startLine="1" endLine="80" /> — windowed read by line numbers.
<write_file path="relative/path">complete contents</write_file> — create or replace a file.
<patch_file path="relative/path"><<<<<<< SEARCH
exact old text
=======
replacement text
>>>>>>> REPLACE</patch_file> — targeted edit (alias: <edit_file>). SEARCH must match exactly.
<run_command timeoutMs="30000">command</run_command> — terminal command.

Rules:
- Never invent file contents or output. <read_file> before editing existing files.
- Do not claim a file was changed unless you emitted <write_file> or <patch_file>.
- If SEARCH text does not match exactly, <read_file> the focused window and retry with exact text.

WORKSPACE TREE:
${truncateLocalText(tree, LOCAL_WORKSPACE_TREE_TOKEN_BUDGET)}`,
    }

    // Convert stored turns into multimodal messages here so attached images reach
// every transport (Foundry, local Ollama, /api/chat) instead of being flattened
// to text. Text-only turns keep a plain string content and are unaffected.
    let conversation: any[] = [systemPrompt, ...toModelMessages(initialMessages)]
    let finalText = ""
    let lastReply: ParsedAgentReply | null = null
    const applied: string[] = []
    const phaseLog: string[] = []
    const changes: WorkspaceChange[] = []
    const toolActivity: ToolActivityEntry[] = []
    const executedCommands: string[] = []
    const actionAttempts = new Map<string, number>()
    // Duplicate tool-call guard state for THIS run. `seenReadSignatures` holds
    // normalized `read_file|path|start-end` keys so the exact same file range is
    // never re-read (and never re-billed to context) twice in one run.
    const seenReadSignatures = new Set<string>()
    let consecutiveDuplicateTurns = 0
    const hardStartTime = Date.now()
    let turnsRemaining = maxTurns
    let verificationResult: VerificationGateResult | null = null
    const cleanTerminalText = (raw: string) => {
      const stripped = raw
        .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
        .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
        .replace(/\r/g, "")
      const lines = stripped.split("\n").filter((line) => {
        const trimmed = line.trim()
        if (!trimmed) return false
        if (/^Microsoft Windows \[Version /i.test(trimmed)) return false
        if (/^\(c\) Microsoft Corporation\./i.test(trimmed)) return false
        if (/^[A-Z]:\\[^>]*>/.test(trimmed)) return false
        if (/__IDEAAI_COMMAND_DONE:/.test(trimmed)) return false
        return true
      })
      return lines.join("\n").trim()
    }
    const formatVerificationBlock = (command: string, result: any) => {
      const exitCode = result?.exitCode ?? "unavailable"
      const rawStdout = cleanTerminalText(String(result?.stdout ?? result?.output ?? result?.content ?? result?.text ?? ""))
      const rawStderr = cleanTerminalText(String(result?.stderr ?? result?.error ?? result?.message ?? ""))
      const dataText = typeof result?.data === "string" ? cleanTerminalText(result.data) : ""
      const parts = [`Exit code: ${exitCode}`]
      if (rawStdout) parts.push(`stdout:\n${rawStdout.slice(-LOCAL_VERIFICATION_CHAR_LIMIT)}`)
      if (rawStderr && rawStderr !== rawStdout) parts.push(`stderr:\n${rawStderr.slice(-LOCAL_VERIFICATION_CHAR_LIMIT)}`)
      if (dataText && dataText !== rawStdout && dataText !== rawStderr) parts.push(`output:\n${dataText.slice(-LOCAL_VERIFICATION_CHAR_LIMIT)}`)
      return `Verification (\`${command}\`):\n${parts.map((part) => `> ${part.replace(/\n/g, "\n> ")}`).join("\n")}`
    }
    let verificationResults: WorkspaceToolResult[] = []
    const writeAgentFile = async (relativePath: string, content: string) => {
      resetInactivityTimer(activeRunIdRef.current)
      const normalizedPath = relativePath.replace(/^\/?workspace\/+/i, "").replace(/^\/+/, "")
      const previous = await AgentBridge.readFileInWorkspace(workspaceRoot, normalizedPath, { snapshot: true })
      if (!previous.success && !/ENOENT/i.test(previous.error || "")) throw new Error(previous.error || "Could not read the original file.")
      const before = previous.success ? String(previous.content || "") : null
      if (needsApproval("file", normalizedPath) && !(await requestApproval("Approve file change", normalizedPath))) {
        applied.push(`[SKIPPED] ${normalizedPath} — approval declined`)
        phaseLog.push(`Skipped ${normalizedPath} — approval declined`)
        toolActivity.push({ type: "write", path: normalizedPath, detail: "skipped" })
        return false
      }
      const t0 = Date.now()
      const diff = lineCounts(before, content)
      const result = await observe(emit, { kind: "edit", path: normalizedPath }, () => AgentBridge.writeFileInWorkspace(workspaceRoot, normalizedPath, content),
        r => ({ success: r.success, ...(r.success ? diff : {}) }))
      const latency = Date.now() - t0
      if (!result.success) throw new Error(result.error || `Could not write ${normalizedPath}`)
      setPlanSteps((current) => updatePlanProgress(current, current.length - 1))
      const change = {
        path: normalizedPath,
        before,
        after: content,
        ...diff,
      }
      const prior = changes.findIndex(c => c.path === normalizedPath)
      const cumulative = prior < 0 ? change : { ...change, before: changes[prior].before, ...lineCounts(changes[prior].before, content) }
      if (prior < 0) changes.push(cumulative)
      else changes[prior] = cumulative
      setWorkspaceChanges((current) => [cumulative, ...current.filter((item) => item.path !== normalizedPath)])
      setInspectorOpen(true)
      setInspectorTab("changes")
      applied.push(`[WRITE] ${relativePath}`)
      phaseLog.push(`Updated ${relativePath}`)
      toolActivity.push({ type: "write", path: normalizedPath })
      actionAttempts.set(normalizedPath, 0)
      appendTrajectoryStep({
        modelName: selectedModel,
        modelTier: modelCapability.tier,
        tool: "write_file",
        toolInput: { path: normalizedPath },
        toolOutput: { success: true, additions: change.additions, deletions: change.deletions },
        latencyMs: latency,
        tokenEstimate: { input: estimateTrajectoryTokens(content), output: 0 },
        verificationExitCode: null,
        ok: true,
      })
      resetInactivityTimer(activeRunIdRef.current)
      return true
    }

    /** Normalized signature used to detect duplicate reads within one run. */
    const readSignature = (relativePath: string, startLine?: number, endLine?: number) =>
      `read_file|${relativePath.toLowerCase()}|${startLine ?? 1}-${endLine ?? "eof"}`

    /**
     * Reads a workspace file for the agent with two hard guardrails:
     *  1) Duplicate guard — an exact (path, start-line, end-line) re-read in the
     *     same run returns a short "already inspected" message instead of the
     *     file body, so context is never re-billed.
     *  2) Large-file chunk cap — an unbounded read of a big file is auto-capped
     *     by the main process to the first READ_FILE_AUTO_CHUNK_WINDOW lines plus
     *     a paging footer, so it can never overflow the model's context window.
     * Returns the tool content plus whether this call was a duplicate.
     */
    const readWorkspaceFileForAgent = async (
      relativePath: string,
      startLine?: number,
      endLine?: number,
    ): Promise<{ content: string; duplicate: boolean; success: boolean; error?: string }> => {
      const signature = readSignature(relativePath, startLine, endLine)
      if (seenReadSignatures.has(signature)) {
        return { content: DUPLICATE_READ_MESSAGE, duplicate: true, success: true }
      }
      // Main-process windowing: pass explicit bounds so a bounded read of a large
      // file stays cheap; an unbounded read is auto-capped there (first 350 lines
      // + paging footer) so it can never overflow the context window.
      const result = await observe(emit, { kind: "view", path: relativePath }, () => AgentBridge.readFileInWorkspace(workspaceRoot, relativePath, { startLine, endLine }), r => ({ success: r.success }))
      if (!result.success) {
        return { content: `ERROR: ${result.error}`, duplicate: false, success: false, error: result.error }
      }
      const content = String(result.content || "")
      // A bounded read returns a raw slice from the main process; annotate it with
      // absolute line numbers so the model can reason about positions in the file.
      if (startLine !== undefined || endLine !== undefined) {
        const s = Math.max(1, startLine || 1)
        const numbered = content.split(/\r?\n/).map((line, i) => `${s + i}: ${line}`).join("\n")
        seenReadSignatures.add(signature)
        return { content: numbered, duplicate: false, success: true }
      }
      // Unbounded read: mark both the plain signature and the auto-window
      // signature so an immediate identical re-read is caught as a duplicate.
      seenReadSignatures.add(signature)
      if (content.includes("[Showing lines 1-")) {
        seenReadSignatures.add(readSignature(relativePath, 1, READ_FILE_AUTO_CHUNK_WINDOW))
      }
      return { content, duplicate: false, success: true }
    }

/** Handles the `list_files` and `run_command` native tools. */
    const executeNativeSideTool = async (
      call: NonNullable<AgentModelReply["toolCalls"]>[number],
      args: Record<string, unknown>,
      relativePath: string,
    ): Promise<{ result: WorkspaceToolResult; touchedFiles: boolean }> => {
      if (call.name === "list_files") {
        const targetRoot = relativePath ? `${workspaceRoot}${/[\\/]$/.test(workspaceRoot) ? "" : "\\"}${relativePath}` : workspaceRoot
        const listing = await observe(emit, { kind: "search", target: relativePath || "Workspace files" }, () => AgentBridge.listDir(targetRoot), r => ({ success: r.success, count: r.files?.length }))
        const listingText = Array.isArray(listing.files)
          ? listing.files.map((entry: any) => `${entry.isDirectory ? "dir " : "file"} ${entry.name}`).join("\n")
          : `ERROR: ${listing.error}`
        return { result: { path: `list: ${relativePath || "."}`, content: listingText }, touchedFiles: false }
      }
      const command = typeof args.command === "string" ? args.command : ""
      if (!command) return { result: { path: "command: (empty)", content: "ERROR: run_command requires a command." }, touchedFiles: false }
      if (!canAutoRun(command)) return {result:{path:command,content:"Automatic verification is off. Do not retry."},touchedFiles:false}
      const key = `cmd:${command}`
      const attempt = actionAttempts.get(key) || 0
      if (attempt >= PER_ACTION_RETRY_CAP) {
        return { result: { path: `command: ${command}`, content: `SKIPPED: command \`${command}\` exceeded retry cap (${PER_ACTION_RETRY_CAP}).` }, touchedFiles: false }
      }
      if (needsApproval("command", command) && !(await requestApproval("Approve terminal command", command))) {
        toolActivity.push({ type: "command", command, detail: "declined" })
        return { result: { path: `command: ${command}`, content: "Not run: approval declined." }, touchedFiles: false }
      }
      executedCommands.push(command)
      resetInactivityTimer(activeRunIdRef.current)
      const commandResult = await runCommand(command)
      resetInactivityTimer(activeRunIdRef.current)
      const ok = commandResult.success
      actionAttempts.set(key, ok ? 0 : attempt + 1)
      setPlanSteps((current) => updatePlanProgress(current, current.length - 1))
      applied.push(`[COMMAND] ${command}`)
      phaseLog.push(`Ran ${command}`)
      toolActivity.push({ type: "command", command })
      appendTrajectoryStep({ modelName: selectedModel, modelTier: modelCapability.tier, tool: "run_command", toolInput: { command }, toolOutput: { success: ok, exitCode: commandResult.exitCode, stdout: commandResult.stdout, stderr: commandResult.stderr }, latencyMs: 0, tokenEstimate: { input: 0, output: estimateTrajectoryTokens(String(commandResult.stdout || "")) }, verificationExitCode: commandResult.exitCode ?? null, ok, error: ok ? undefined : commandResult.error })
      return { result: { path: `command: ${command}`, content: formatVerificationBlock(command, commandResult) }, touchedFiles: false }
    }
/**
     * Executes the real native tool calls a cloud model requested against the
     * active workspace. Returns the tool_result payloads plus whether any file
     * was written/edited (which triggers the verification gate).
     */
    const executeNativeToolCalls = async (
      calls: NonNullable<AgentModelReply["toolCalls"]>,
    ): Promise<{ results: WorkspaceToolResult[]; touchedFiles: boolean; duplicateReads: number; readAttempts: number }> => {
      const results: WorkspaceToolResult[] = []
      let touchedFiles = false
      let duplicateReads = 0
      let readAttempts = 0
      for (const call of calls) {
        const args = (call.args || {}) as Record<string, unknown>
        const rawPath = typeof args.path === "string" ? args.path : ""
        const relativePath = rawPath.replace(/^\/?workspace\/+/i, "").replace(/^\/+/, "").trim()
        if (call.name === "read_file") {
          readAttempts += 1
          const startLine = typeof args.startLine === "number" ? args.startLine : undefined
          const endLine = typeof args.endLine === "number" ? args.endLine : undefined
          const read = await readWorkspaceFileForAgent(relativePath, startLine, endLine)
          if (read.duplicate) duplicateReads += 1
          results.push({ path: relativePath, content: read.content })
          toolActivity.push({ type: "read", path: relativePath, detail: read.duplicate ? "duplicate" : undefined })
          appendTrajectoryStep({ modelName: selectedModel, modelTier: modelCapability.tier, tool: "read_file", toolInput: { path: relativePath, startLine, endLine }, toolOutput: { success: read.success, duplicate: read.duplicate }, latencyMs: 0, tokenEstimate: { input: 0, output: estimateTrajectoryTokens(read.content) }, verificationExitCode: null, ok: read.success, error: read.error })
        } else if (call.name === "write_file") {
          const content = typeof args.content === "string" ? args.content : ""
          if (!await writeAgentFile(relativePath, content)) { results.push({ path: relativePath, content: "Not written: approval declined." }); continue }
          touchedFiles = true
          results.push({ path: relativePath, content: `Wrote ${relativePath} (${content.split(/\r?\n/).length} lines).` })
        } else if (call.name === "edit_file") {
          const search = typeof args.search === "string" ? args.search : ""
          const replace = typeof args.replace === "string" ? args.replace : ""
          const key = `edit:${relativePath}`
          const attempt = actionAttempts.get(key) || 0
          if (attempt >= PER_ACTION_RETRY_CAP) {
            results.push({ path: `edit: ${relativePath}`, content: `SKIPPED: edit ${relativePath} exceeded retry cap (${PER_ACTION_RETRY_CAP}).` })
            continue
          }
          const previous = await AgentBridge.readFileInWorkspace(workspaceRoot, relativePath, { snapshot: true })
          const before = previous.success ? String(previous.content || "") : ""
          const patched = search ? replaceAcrossLineEndings(before, search, replace) : null
          if (!search || patched === null) {
            actionAttempts.set(key, attempt + 1)
            const err = noMatchError(relativePath, search, before, attempt + 1)
            results.push({ path: `edit: ${relativePath}`, content: `${err.message}\n${err.hint || ""}`.trim() })
            continue
          }
          actionAttempts.set(key, 0)
          if (!await writeAgentFile(relativePath, patched)) { results.push({ path: relativePath, content: "Not edited: approval declined." }); continue }
          touchedFiles = true
          results.push({ path: relativePath, content: `Edited ${relativePath} (1 replacement).` })
        } else if (call.name === "list_files" || call.name === "run_command") {
          const handled = await executeNativeSideTool(call, args, relativePath)
          if (handled.touchedFiles) touchedFiles = true
          results.push(handled.result)
        } else {
          results.push({ path: call.name, content: `ERROR: unknown tool \`${call.name}\`.` })
        }
      }
      return { results, touchedFiles, duplicateReads, readAttempts }
    }
    // Snapshot the abort signal for THIS run. If the user hits Stop, an inactivity
    // timeout, or the wall-clock timeout fires, the signal aborts and the loop
    // stops driving the model/disk instead of running on after the UI gave up.
    const runAbortSignal = abortControllerRef.current?.signal
    const isRunCancelled = () => Boolean(runAbortSignal?.aborted)

    for (let round = 0; round < maxTurns && turnsRemaining > 0; round += 1) {
      turnsRemaining -= 1
      verificationResults = []

      // Cooperative cancellation guard (Stop / timeout).
      if (isRunCancelled()) {
        phaseLog.push("Run cancelled — stopping.")
        break
      }

      // Wall-clock hard guardrail.
      if (Date.now() - hardStartTime > WALL_CLOCK_TIMEOUT_MS) {
        phaseLog.push(`Wall-clock timeout (${WALL_CLOCK_TIMEOUT_MS / 1000}s) reached — stopping.`)
        break
      }

      const packedConversation = sanitizeToolMessageOrder(packConversationByTier(conversation, modelCapability))
      const modelReply = await requestModel(packedConversation)
      finalText = modelReply.loopText
      lastReply = modelReply.parsed

      // The model's own plan_steps become the roadmap shown next to the chat.
      if (modelReply.parsed.planSteps.length > 0) {
        const active = planActiveIndex(modelReply.parsed.action, modelReply.parsed.planSteps.length)
        const planDone = modelReply.parsed.action === "final_answer" || active >= modelReply.parsed.planSteps.length
        setPlanSteps((current) =>
          modelReply.parsed.planSteps.map((title, index) => ({
            id: current[index]?.id || `agent-${Date.now()}-${index}`,
            title,
            state: planDone || index < active ? "completed" : index === active ? "running" : "pending",
          }))
        )
      }

      const reads = Array.from(finalText.matchAll(/<read_file\s+path=["']([^"']+)["'](?:\s+startLine=["'](\d+)["'])?(?:\s+endLine=["'](\d+)["'])?\s*\/?>/gi))
      const writes = Array.from(finalText.matchAll(/<write_file\s+path=["']([^"']+)["']>([\s\S]*?)<\/write_file>/gi))
      const commands = Array.from(finalText.matchAll(/<run_command(?:\s+timeoutMs=["'](\d+)["'])?>([\s\S]*?)<\/run_command>/gi))
      const fencedWrites = Array.from(
        finalText.matchAll(
          /\[(?:NEW|MODIFY)\]\s+([^\r\n]+?)(?:\s+\(\+\d+\s+-\d+\))?\s*\r?\n+```[^\r\n]*\r?\n([\s\S]*?)```/gi
        )
      )
      const patches: RegExpMatchArray[] = Array.from(finalText.matchAll(/<patch_file\s+path=["']([^"']+)["']>([\s\S]*?)<\/patch_file>/gi))
      const editFiles = Array.from(finalText.matchAll(/<edit_file\s+path=["']([^"']+)["']>([\s\S]*?)<\/edit_file>/gi))
      // `<edit_file>` is an alias for `<patch_file>`; normalize both into one list.
      for (const match of editFiles) patches.push(match)

      // --- Native tool calls (cloud models) ---
      // When the provider returns real tool_calls, execute them against the
      // workspace and feed the real results back. The XML parsing below remains
      // as a fallback for providers that only emit tagged text.
      const nativeToolCalls = Array.isArray(modelReply.toolCalls) ? modelReply.toolCalls : []
      if (nativeToolCalls.length > 0) {
        const nativeResults = await executeNativeToolCalls(nativeToolCalls)
        // Circuit breaker: count consecutive turns where EVERY tool call was a
        // duplicate read (no real progress). Real work resets the streak.
        const allDuplicates = nativeResults.readAttempts > 0 && nativeResults.duplicateReads === nativeToolCalls.length
        consecutiveDuplicateTurns = allDuplicates && !nativeResults.touchedFiles ? consecutiveDuplicateTurns + 1 : 0
        if (consecutiveDuplicateTurns >= DUPLICATE_TOOL_STREAK_LIMIT) {
          phaseLog.push(`Stopped after ${consecutiveDuplicateTurns} duplicate tool-call turns.`)
          conversation = [
            ...conversation,
            { role: "assistant", content: finalText },
            { role: "user", content: "[CIRCUIT BREAKER] You have repeated the same tool calls ${DUPLICATE_TOOL_STREAK_LIMIT} turns in a row without making progress. Stop calling tools now and reply with a concise final summary of what you have found so far and the concrete next step for the user." },
          ]
          break
        }
        if (nativeResults.touchedFiles && await approveVerification()) {
          const verify = await runCommand(verificationCommand)
          verificationResults.push({ path: "verification: workspace", content: `${verificationCommand}\nexit=${verify.exitCode ?? "unavailable"}\n${String(verify.stdout || "").slice(-LOCAL_VERIFICATION_CHAR_LIMIT)}\n${String(verify.stderr || verify.error || "").slice(-LOCAL_VERIFICATION_CHAR_LIMIT)}` })
          applied.push(verify.success ? "[VERIFY] workspace" : "[VERIFY FAILED] workspace")
          phaseLog.push(verify.success ? "Verified workspace (npx tsc --noEmit)" : "Workspace verification failed")
          toolActivity.push({ type: "verify", path: "workspace", detail: verify.success ? "passed" : "failed" })
        }
        const combinedNative = [...nativeResults.results, ...verificationResults]
          .map((result) => `<tool_result path="${result.path}">\n${result.content}\n</tool_result>`)
          .join("\n")
        conversation = [
          ...conversation,
          {
            role: "assistant",
            content: finalText,
            tool_calls: nativeToolCalls.map((call) => ({ id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args || {}) } })),
          },
          ...nativeToolCalls.map((call, index) => ({
            role: "tool",
            tool_call_id: call.id,
            name: call.name,
            content: nativeResults.results[index]?.content || "(no result)",
          })),
          { role: "user", content: `TOOL RESULTS:\n${truncateLocalText(combinedNative, contextBudget.maxToolResultsTotalChars)}\nContinue the task. Do not repeat completed tool calls; finish with a brief factual summary of the files changed.` },
        ]
        continue
      }

      if (!reads.length && !writes.length && !commands.length && !fencedWrites.length && !patches.length && !verificationResults.length) break

      const toolResults: WorkspaceToolResult[] = []
      let remainingToolChars = contextBudget.maxToolResultsTotalChars
      let xmlReadAttempts = 0
      let xmlDuplicateReads = 0
      for (const match of reads.slice(0, 4)) {
        const relativePath = match[1].trim()
        const startLine = match[2] ? parseInt(match[2], 10) : undefined
        const endLine = match[3] ? parseInt(match[3], 10) : undefined
        const t0 = Date.now()
        xmlReadAttempts += 1
        const read = await readWorkspaceFileForAgent(relativePath, startLine, endLine)
        if (read.duplicate) xmlDuplicateReads += 1
        const latency = Date.now() - t0
        const content = read.content
        remainingToolChars = Math.max(0, remainingToolChars - content.length)
        toolResults.push({ path: relativePath, content })
        toolActivity.push({ type: "read", path: relativePath, detail: read.duplicate ? "duplicate" : undefined })
        appendTrajectoryStep({
          modelName: selectedModel,
          modelTier: modelCapability.tier,
          tool: "read_file",
          toolInput: { path: relativePath, startLine, endLine },
          toolOutput: { success: read.success, linesRead: content.split(/\r?\n/).length, duplicate: read.duplicate },
          latencyMs: latency,
          tokenEstimate: { input: 0, output: estimateTrajectoryTokens(content) },
          verificationExitCode: null,
          ok: read.success,
          error: read.error,
        })
      }
      // Circuit breaker (XML path): a turn that ONLY re-read duplicate ranges
      // makes no progress. After DUPLICATE_TOOL_STREAK_LIMIT such turns in a
      // row, stop and force a final summary.
      const xmlAllDuplicates = xmlReadAttempts > 0
        && xmlDuplicateReads === xmlReadAttempts
        && !writes.length && !fencedWrites.length && !patches.length && !commands.length
      consecutiveDuplicateTurns = xmlAllDuplicates ? consecutiveDuplicateTurns + 1 : 0
      if (consecutiveDuplicateTurns >= DUPLICATE_TOOL_STREAK_LIMIT) {
        phaseLog.push(`Stopped after ${consecutiveDuplicateTurns} duplicate tool-call turns.`)
        conversation = [
          ...conversation,
          { role: "assistant", content: finalText },
          {
            role: "user",
            content: `TOOL RESULTS:\n${truncateLocalText(toolResults.map((result) => `<tool_result path="${result.path}">\n${result.content}\n</tool_result>`).join("\n"), contextBudget.maxToolResultsTotalChars)}\n[CIRCUIT BREAKER] You have repeated the same reads ${DUPLICATE_TOOL_STREAK_LIMIT} turns in a row without making progress. Stop calling tools now and reply with a concise final summary of what you have found so far and the concrete next step for the user.`,
          },
        ]
        break
      }
      // Guard: a `<write_file>` with empty/whitespace-only body is almost always
      // the model narrating the tag format, not a real write. Never blank a file
      // on it — refuse and tell the model why.
      const writeIsReal = (content: string) => /\S/.test(content)
      for (const match of writes) {
        const relativePath = match[1].trim()
        if (!writeIsReal(match[2])) {
          toolResults.push({ path: relativePath, content: `SKIPPED: <write_file path="${relativePath}"> had an empty body; nothing was written. Emit the complete file contents.` })
          continue
        }
        const key = `write:${relativePath}`
        const attempt = actionAttempts.get(key) || 0
        if (attempt >= PER_ACTION_RETRY_CAP) {
          toolResults.push({ path: relativePath, content: `SKIPPED: write to \`${relativePath}\` exceeded retry cap (${PER_ACTION_RETRY_CAP}).` })
          continue
        }
        actionAttempts.set(key, attempt + 1)
        await writeAgentFile(relativePath, match[2])
      }
      for (const match of fencedWrites) {
        const relativePath = match[1].trim()
        if (writes.some((write) => write[1].trim() === relativePath)) continue
        if (!writeIsReal(match[2])) continue
        const key = `write:${relativePath}`
        const attempt = actionAttempts.get(key) || 0
        if (attempt >= PER_ACTION_RETRY_CAP) {
          toolResults.push({ path: relativePath, content: `SKIPPED: write to \`${relativePath}\` exceeded retry cap (${PER_ACTION_RETRY_CAP}).` })
          continue
        }
        actionAttempts.set(key, attempt + 1)
        await writeAgentFile(relativePath, match[2])
      }
      for (const match of patches) {
        const relativePath = match[1].trim()
        const key = `patch:${relativePath}`
        const attempt = actionAttempts.get(key) || 0
        if (attempt >= PER_ACTION_RETRY_CAP) {
          toolResults.push({ path: relativePath, content: `SKIPPED: patch to \`${relativePath}\` exceeded retry cap (${PER_ACTION_RETRY_CAP}).` })
          continue
        }
        const patch = match[2].match(/<<<<<<< SEARCH\s*\n([\s\S]*?)\n=======\s*\n([\s\S]*?)\n>>>>>>> REPLACE/)
        if (!patch) {
          actionAttempts.set(key, attempt + 1)
          const err = invalidPatchError(relativePath, "Missing <<<<<<< SEARCH / ======= / >>>>>>> REPLACE markers.")
          toolResults.push({ path: `patch: ${relativePath}`, content: err.message, error: err })
          continue
        }
        const t0 = Date.now()
        const previous = await AgentBridge.readFileInWorkspace(workspaceRoot, relativePath, { snapshot: true })
        const before = previous.success ? String(previous.content || "") : ""
        const latency = Date.now() - t0
        const patched = replaceAcrossLineEndings(before, patch[1], patch[2])
        if (patched === null) {
          actionAttempts.set(key, attempt + 1)
          const err = noMatchError(relativePath, patch[1], before, attempt + 1)
          toolResults.push({ path: `patch: ${relativePath}`, content: err.message, error: err })
          if (err.hint) toolResults.push({ path: `patch: ${relativePath}:hint`, content: err.hint })
          continue
        }
        actionAttempts.set(key, 0)
        if (!await writeAgentFile(relativePath, patched)) continue
        appendTrajectoryStep({
          modelName: selectedModel,
          modelTier: modelCapability.tier,
          tool: "patch_file",
          toolInput: { path: relativePath },
          toolOutput: { success: true },
          latencyMs: latency,
          tokenEstimate: { input: 0, output: 0 },
          verificationExitCode: null,
          ok: true,
        })
      }
      for (const match of commands) {
        const timeoutMs = match[1] ? parseInt(match[1], 10) : 30000
        const command = match[2].trim()
        if (!canAutoRun(command)) { toolResults.push({path:command,content:"Automatic verification is off."}); continue }
        const key = `cmd:${command}`
        const attempt = actionAttempts.get(key) || 0
        if (attempt >= PER_ACTION_RETRY_CAP) {
          toolResults.push({ path: `command: ${command}`, content: `SKIPPED: command \`${command}\` exceeded retry cap (${PER_ACTION_RETRY_CAP}).` })
          continue
        }
        if (needsApproval("command", command) && !(await requestApproval("Approve terminal command", command))) {
          toolResults.push({ path: `command: ${command}`, content: "Not run: approval declined." })
          toolActivity.push({ type: "command", command, detail: "declined" })
          continue
        }
        executedCommands.push(command)
        resetInactivityTimer(activeRunIdRef.current)
        const t0 = Date.now()
        const commandResult = await runCommand(command)
        const latency = Date.now() - t0
        resetInactivityTimer(activeRunIdRef.current)
        const ok = commandResult.success
        actionAttempts.set(key, ok ? 0 : (attempt + 1))
        setPlanSteps((current) => updatePlanProgress(current, current.length - 1))
        toolResults.push({
          path: `command: ${command}`,
          content: formatVerificationBlock(command, commandResult),
        })
        applied.push(`[COMMAND] ${command}`)
        phaseLog.push(`Ran ${command}`)
        toolActivity.push({ type: "command", command })
        appendTrajectoryStep({
          modelName: selectedModel,
          modelTier: modelCapability.tier,
          tool: "run_command",
          toolInput: { command, timeoutMs },
          toolOutput: { success: ok, exitCode: commandResult.exitCode, stdout: commandResult.stdout, stderr: commandResult.stderr },
          latencyMs: latency,
          tokenEstimate: { input: 0, output: estimateTrajectoryTokens(String(commandResult.stdout || "")) },
          verificationExitCode: commandResult.exitCode ?? null,
          ok,
          error: ok ? undefined : commandResult.error,
        })
      }

      if ((writes.length || fencedWrites.length || patches.length) && await approveVerification()) {
        executedCommands.push("npx tsc --noEmit --pretty false")
        const verify = await runCommand(verificationCommand)
        const verificationText = `${verificationCommand}\nexit=${verify.exitCode ?? "unavailable"}\n${String(verify.stdout || "").slice(-LOCAL_VERIFICATION_CHAR_LIMIT)}\n${String(verify.stderr || verify.error || "").slice(-LOCAL_VERIFICATION_CHAR_LIMIT)}`
        verificationResults.push({ path: "verification: workspace", content: verificationText })
        applied.push(verify.success ? "[VERIFY] workspace" : "[VERIFY FAILED] workspace")
        phaseLog.push(verify.success ? `Verified workspace (npx tsc --noEmit)` : `Workspace verification failed`)
        toolActivity.push({ type: "verify", path: "workspace", detail: verify.success ? "passed" : "failed" })
      }

      // Verification gate: if code changed and verification failed, feed diagnostics back for repair.
      const workspaceVerifyFailed = verificationResults.some((v) => v.path === "verification: workspace" && !v.content.includes("exit=0"))
      if (workspaceVerifyFailed && (writes.length || fencedWrites.length || patches.length) && await approveVerification()) {
        verificationResult = await verifyWorkspace()
        const repairPrompt = `VERIFICATION FAILED: \`npx tsc --noEmit --pretty false\` exited with code ${verificationResult.exitCode}.\n\nCompiler/test diagnostics:\n${verificationResult.diagnostics.slice(0, 10).join("\n")}\n\nRepair the exact file(s) causing these errors. Read each affected file with <read_file>, apply a targeted <patch_file> fix, then re-verify with \`npx tsc --noEmit --pretty false\`. Do not claim completion until exit code is 0. If you cannot fix after ${MAX_REPAIR_PASSES} attempts, report TASK_BLOCKED with the exact remaining diagnostics.`
        conversation = [
          ...conversation,
          { role: "assistant", content: finalText },
          { role: "user", content: repairPrompt },
        ]
        continue
      }

      const combinedToolResults = [...toolResults, ...verificationResults]
        .map((result) => `<tool_result path="${result.path}">\n${result.content}\n</tool_result>`)
        .join("\n")
      conversation = [
        ...conversation,
        { role: "assistant", content: finalText },
        {
          role: "user",
          content: `TOOL RESULTS:\n${truncateLocalText(combinedToolResults, contextBudget.maxToolResultsTotalChars)}\nContinue the task. If verification failed, repair the exact error with focused self-healing passes. Do not repeat completed tool calls.`,
        },
      ]
    }

    // Layer 2: Deterministic Tool-Call Recovery Loop.
    const toolCallsExecuted = phaseLog.length > 0 || changes.length > 0 || verificationResults.length > 0
    const userRequestedCodeEdit = /\b(edit|modify|change|update|create|write|add|remove|delete|fix|patch|rewrite|implement)\b/i.test(userIntent || "")
    const userRequestedActions = userRequestedCodeEdit || /\b(command|terminal|run|execute|tsc|build|npm|node|verify|test|check|inspect|read|save|apply)\b/i.test(userIntent || "")

    if ((userRequestedActions && !toolCallsExecuted) || (userRequestedCodeEdit && changes.length === 0)) {
      // 1-pass structured tool-call recovery: remind the model of the exact tool schema.
      const recoveryPrompt = [
        `You previously failed to call any tool for this request. Do it now.`,
        `User request: ${userIntent || localInput}`,
        "",
        "Call exactly one tool with the provided function-calling interface (read_file, write_file, edit_file, list_files, run_command). If function calling is unavailable, emit exactly one tag in this XML format instead:",
        "  <read_file path=\"relative/path\" startLine=\"1\" endLine=\"80\"/> — read a workspace file (windowed by line numbers)",
        "  <write_file path=\"relative/path\">file contents</write_file> — create or replace a file",
        "  <edit_file path=\"relative/path\"><<<<<<< SEARCH\nexact old text\n=======\nreplacement text\n>>>>>>> REPLACE</edit_file> — targeted edit",
        "  <run_command>command</run_command> — run a terminal command",
        "",
        "Emit exactly one tool call and nothing else. Do not write prose, code blocks, or completion claims.",
      ].join("\n")

      try {
        const recoveryReply = await requestModel(sanitizeToolMessageOrder([...packConversationByTier(conversation, modelCapability), { role: "user", content: recoveryPrompt }]))
        // Native tool calls in the recovery reply run through the same loop.
        if (Array.isArray(recoveryReply.toolCalls) && recoveryReply.toolCalls.length > 0) {
          const recoveryNative = await executeNativeToolCalls(recoveryReply.toolCalls)
          lastReply = recoveryReply.parsed
          finalText = recoveryReply.loopText
          if (recoveryNative.results.length > 0) {
            // Real tools already ran on disk. Verification runs here so the
            // recovery path reports a truthful exit code, then the loop ends.
            if (recoveryNative.touchedFiles && await approveVerification()) {
              const verify = await runCommand(verificationCommand)
              verificationResults.push({ path: "verification: workspace", content: `${verificationCommand}\nexit=${verify.exitCode ?? "unavailable"}\n${String(verify.stdout || "").slice(-LOCAL_VERIFICATION_CHAR_LIMIT)}\n${String(verify.stderr || verify.error || "").slice(-LOCAL_VERIFICATION_CHAR_LIMIT)}` })
              applied.push(verify.success ? "[VERIFY] workspace" : "[VERIFY FAILED] workspace")
              phaseLog.push(verify.success ? "Verified workspace (npx tsc --noEmit)" : "Workspace verification failed")
              toolActivity.push({ type: "verify", path: "workspace", detail: verify.success ? "passed" : "failed" })
            }
            const verdict = recoveryNative.touchedFiles && latestSettings.current.autoVerify ? (applied.at(-1) === "[VERIFY] workspace" ? "passed" : "failed") : "blocked"
            finalizeTrajectoryRun(runId, verdict)
            setVerdict(verdict)
            return {
              text: finalText,
              applied,
              phaseSummaries: phaseLog.length ? phaseLog.slice(-3) : ["Ran tools"],
              changes,
              toolActivity,
              reply: lastReply ?? undefined,
              noToolCallsExecuted: false,
            }
          }
        }
        const recoveryText = recoveryReply.loopText
        lastReply = recoveryReply.parsed
        const recoveryReads = Array.from(recoveryText.matchAll(/<read_file\s+path=["']([^"']+)["'](?:\s+startLine=["'](\d+)["'])?(?:\s+endLine=["'](\d+)["'])?\s*\/?>/gi))
        const recoveryWrites = Array.from(recoveryText.matchAll(/<write_file\s+path=["']([^"']+)["']>([\s\S]*?)<\/write_file>/gi))
        const recoveryCommands = Array.from(recoveryText.matchAll(/<run_command(?:\s+timeoutMs=["'](\d+)["'])?>([\s\S]*?)<\/run_command>/gi))
        const recoveredResults: WorkspaceToolResult[] = []

        if (recoveryReads.length || recoveryWrites.length || recoveryCommands.length) {
          for (const match of recoveryReads.slice(0, 4)) {
            const relativePath = match[1].trim()
            const startLine = match[2] ? parseInt(match[2], 10) : undefined
            const endLine = match[3] ? parseInt(match[3], 10) : undefined
            const t0 = Date.now()
            const read = await readWorkspaceFileForAgent(relativePath, startLine, endLine)
            const latency = Date.now() - t0
            const content = read.content
            recoveredResults.push({ path: relativePath, content })
            toolActivity.push({ type: "read", path: relativePath, detail: read.duplicate ? "duplicate" : undefined })
            appendTrajectoryStep({
              modelName: selectedModel,
              modelTier: modelCapability.tier,
              tool: "read_file",
              toolInput: { path: relativePath, startLine, endLine },
              toolOutput: { success: read.success, linesRead: content.split(/\r?\n/).length, duplicate: read.duplicate },
              latencyMs: latency,
              tokenEstimate: { input: 0, output: estimateTrajectoryTokens(content) },
              verificationExitCode: null,
              ok: read.success,
              error: read.error,
            })
          }
          for (const match of recoveryWrites) {
            const relativePath = match[1].trim()
            const t0 = Date.now()
            if (!await writeAgentFile(relativePath, match[2])) continue
            const latency = Date.now() - t0
            appendTrajectoryStep({
              modelName: selectedModel,
              modelTier: modelCapability.tier,
              tool: "write_file",
              toolInput: { path: relativePath },
              toolOutput: { success: true },
              latencyMs: latency,
              tokenEstimate: { input: estimateTrajectoryTokens(match[2]), output: 0 },
              verificationExitCode: null,
              ok: true,
            })
          }
          for (const match of recoveryCommands) {
            const command = match[2].trim()
            if (!canAutoRun(command)) continue
            if (needsApproval("command",command) && !await requestApproval("Approve terminal command",command)) continue
            executedCommands.push(command)
        resetInactivityTimer(activeRunIdRef.current)
        const commandResult = await runCommand(command)
        resetInactivityTimer(activeRunIdRef.current)
            const t0 = Date.now()
            const ok = commandResult.success
            const latency = Date.now() - t0
            appendTrajectoryStep({
              modelName: selectedModel,
              modelTier: modelCapability.tier,
              tool: "run_command",
              toolInput: { command },
              toolOutput: { success: ok, exitCode: commandResult.exitCode },
              latencyMs: latency,
              tokenEstimate: { input: 0, output: estimateTrajectoryTokens(String(commandResult.stdout || "")) },
              verificationExitCode: commandResult.exitCode ?? null,
              ok,
            })
            recoveredResults.push({
              path: `command: ${command}`,
              content: formatVerificationBlock(command, commandResult),
            })
            applied.push(`[COMMAND] ${command}`)
            phaseLog.push(`Ran ${command}`)
            toolActivity.push({ type: "command", command })
          }
        }
        if (recoveredResults.length > 0) {
            const combinedToolResults = recoveredResults
              .map((result) => `<tool_result path="${result.path}">\n${result.content}\n</tool_result>`)
              .join("\n")
            conversation = [
              ...conversation,
              { role: "assistant", content: finalText },
              {
                role: "user",
                content: `TOOL RESULTS:\n${truncateLocalText(combinedToolResults, 2200)}\nContinue the task and finish with a concise summary.`,
              },
            ]
          }
      } catch {
        // Recovery request failed — fall through to safe-command fallback.
      }

      // Safe-command extractor fallback: execute explicitly requested safe commands directly.
      const safeCmdMatch = SAFE_VERIFICATION_COMMANDS.find((c) => c.pattern.test(userIntent || ""))
      if (safeCmdMatch && (!needsApproval("command",safeCmdMatch.command) || await requestApproval("Approve terminal command",safeCmdMatch.command))) {
        try {
          executedCommands.push(safeCmdMatch.command)
          const verifyResult = await runCommand(safeCmdMatch.command)
          const verifyBlock = formatVerificationBlock(safeCmdMatch.command, verifyResult)
          applied.push(`[VERIFY] ${safeCmdMatch.command}`)
          phaseLog.push(verifyResult.success ? `Verified via ${safeCmdMatch.command}` : `Verification failed: ${safeCmdMatch.command}`)
          const finalResponse = `${finalText ? `${finalText}\n\n` : ""}${verifyBlock}`
          finalizeTrajectoryRun(runId, verifyResult.success ? "passed" : "failed")
          setVerdict(verifyResult.success ? "passed" : "failed")
          return {
            text: finalResponse,
            applied,
            phaseSummaries: [verifyResult.success ? `Verified via ${safeCmdMatch.command} (Exit code: 0)` : `Verification failed: ${safeCmdMatch.command} (Exit code: 1)`],
            changes,
            toolActivity,
            reply: lastReply ?? undefined,
            noToolCallsExecuted: false,
          }
        } catch {
          // Fall through to final no-tool-calls response.
        }
      }

      setPlanSteps((current) => current.map((step) => ({ ...step, state: "failed" })))
      finalizeTrajectoryRun(runId, "blocked")
      setVerdict("blocked")
      return {
        text: finalText,
        applied: [],
        phaseSummaries: ["No tool calls executed yet — retrying or inspecting workspace"],
        changes: [],
        toolActivity,
        reply: lastReply ?? undefined,
        noToolCallsExecuted: true,
      }
    }

    // Deterministic verification fallback: if the prompt requested a safe check and no real command execution ran it, execute it locally.
    const normalizeVerifyCmd = (cmd: string) =>
      cmd.trim().replace(/\s+--pretty\s+false\b/gi, "").replace(/\s+/g, " ").toLowerCase()
    const promptCorpus = `${userIntent || ""}\n${latestUserMessage?.content || ""}`
    const requestedVerifyCmd = SAFE_VERIFICATION_COMMANDS.find((c) => c.pattern.test(promptCorpus))
    const alreadyExecutedVerify = requestedVerifyCmd
      ? executedCommands.some((cmd) => {
          const normExec = normalizeVerifyCmd(cmd)
          const normReq = normalizeVerifyCmd(requestedVerifyCmd.command)
          return normExec === normReq || normExec.startsWith(`${normReq} `)
        })
      : false
    if (requestedVerifyCmd && !alreadyExecutedVerify && (!needsApproval("command",requestedVerifyCmd.command) || await requestApproval("Approve terminal command",requestedVerifyCmd.command))) {
      try {
        executedCommands.push(requestedVerifyCmd.command)
        const verifyResult = await runCommand(requestedVerifyCmd.command)
        applied.push(`[VERIFY] ${requestedVerifyCmd.command}`)
        phaseLog.push(verifyResult.success ? `Verified via ${requestedVerifyCmd.command} (Exit code: 0)` : `Verification failed: ${requestedVerifyCmd.command} (Exit code: 1)`)
        finalText = `${finalText ? `${finalText}\n\n` : ""}${formatVerificationBlock(requestedVerifyCmd.command, verifyResult)}`
      } catch {
        // Ignore fallback execution errors and return the model output as-is.
      }
    }

    // End-of-turn verification gate (final completion contract).
    const hasCodeChanges = changes.length > 0
    if (hasCodeChanges && !verificationResult && await approveVerification()) {
      verificationResult = await verifyWorkspace()
    }

    // Compact phase summaries: count-based instead of per-file line dumps.
    const updatedFiles = phaseLog.filter((line) => line.startsWith("Updated ")).length
    const skippedFiles = phaseLog.filter((line) => line.startsWith("Skipped ")).length
    const ranCommands = phaseLog.filter((line) => line.startsWith("Ran ")).length
    const verifiedItems = phaseLog.filter((line) => line.startsWith("Verified ")).length
    const failedVerifications = phaseLog.filter((line) => line.startsWith("Verification failed")).length

    // No-op prevention: if user asked for code changes but no edits happened,
    // require an explicit explanation instead of silently claiming completion.
    const requestsCodeChange = /\b(edit|modify|change|update|create|write|fix|patch|rewrite|implement|apply|delete|remove)\b/i.test(userIntent || "")
    const anyFileEdit = changes.length > 0 || updatedFiles > 0
    if (requestsCodeChange && !anyFileEdit && !toolCallsExecuted) {
      finalText = `${finalText ? `${finalText}\n\n` : ""}No file changes were made. The request could not be completed because no concrete file patch was produced. Please specify the exact file path and changes needed, or clarify if this was intended as a read-only inspection.`
    }

    const phaseSummaries: string[] = []
    if (updatedFiles > 0) phaseSummaries.push(`Updated ${updatedFiles} file${updatedFiles > 1 ? "s" : ""}`)
    if (skippedFiles > 0) phaseSummaries.push(`Skipped ${skippedFiles} file${skippedFiles > 1 ? "s" : ""} (approval declined)`)
    if (ranCommands > 0) phaseSummaries.push(`Ran ${ranCommands} command${ranCommands > 1 ? "s" : ""}`)
    if (verifiedItems > 0) phaseSummaries.push(`Verified ${verifiedItems} item${verifiedItems > 1 ? "s" : ""}`)
    if (failedVerifications > 0) phaseSummaries.push(`${failedVerifications} verification${failedVerifications > 1 ? "s" : ""} failed`)

    // Finalize trajectory + task checkpoint with verdict.
    const finalVerdict = verificationResult?.verdict === "passed" ? "passed" : verificationResult?.verdict === "blocked" || (hasCodeChanges && !verificationResult) ? "blocked" : (hasCodeChanges ? "failed" : "passed")
    finalizeTrajectoryRun(runId, finalVerdict)
    setVerdict(finalVerdict)
    const finalizedCheckpoint = finalizeCheckpoint(checkpoint, finalVerdict === "blocked" ? "blocked" : finalVerdict === "passed" ? "completed" : "failed")
    setTaskCheckpointState(finalizedCheckpoint)
    saveTaskCheckpoint(finalizedCheckpoint)

    return { text: finalText, applied, phaseSummaries, changes, toolActivity, reply: lastReply ?? undefined }
  }

  const runLocalAgent = async (workspaceRoot: string, initialMessages: ChatMessage[]): Promise<AgentRunResult> => {
    const emit = activityEmitter.current
    const latest = [...initialMessages].reverse().find(message => message.role === "user")
    const size = selectedModel.match(/(?:^|[:_-])(\d+(?:\.\d+)?)b(?:$|[:_-])/i)
    const minimal = !size || Number(size[1]) <= 8
    if (shouldUseLocalFastPath(initialMessages)) {
      const result = await observe(emit, { kind: "thinking" }, () => AgentBridge.askLocalAI([
        { role: "system", content: `${AMERICAN_ENGLISH_INSTRUCTION} You are Turaen's fast local assistant. Answer briefly and directly. Do not inspect files, use tools, or provide a generic summary.` },
        toModelMessage(latest ?? { id: "latest", role: "user", content: "" }),
      ], { fastPath: true, minimal, model: selectedModel }), r => ({ success: r.success }))
      if (!result.success) throw new Error(result.error || "Local Ollama request failed")
      return { text: String(result.text || result.content || ""), applied: [], phaseSummaries: [], changes: [], toolActivity: [] }
    }
    if (minimal && latest) {
      const run = crypto.randomUUID()
      const signal = abortControllerRef.current!.signal
      const task = [extractUserIntent(latest.content), ...Array.from(latest.content.matchAll(/\[(?:Workspace|Attached) file:\s*([^\]]+)\]/gi), m => m[1])].join("\n").slice(0, 4000)
      const requested = /\b(fix|edit|modify|change|create|write|delete|refactor|implement|test|run|build|commit)\b/i.test(task)
      const step = (a: import("@/lib/autonomous/local-workspace").LocalAction) => AgentBridge.localWorkspaceStep(run, workspaceRoot, a)
      setVerdict(null)
      try {
        const explorer = await observe(emit, { kind: "search", target: "Workspace files" }, () => step({ tool: "explore", query: task }), r => ({ success: r.success, count: r.count }))
        if (!explorer.success) throw new Error(explorer.error || "Local workspace inspection failed.")
        const r = await runMinimalAgent(task, explorer, {
          emit,
          ask: async content => {
            const response = await AgentBridge.askLocalAI([
              { role: "system", content: MINIMAL }, toModelMessage({ ...latest, content }),
            ], { minimal: true, model: selectedModel })
            if (!response.success) throw new Error(response.error || "Local Ollama request failed.")
            return response.text || ""
          },
          execute: step,
          approve: async (kind, detail) => !needsApproval(kind, detail) || await requestApproval(kind === "file" ? "Approve file change" : "Approve terminal command", detail),
          check: () => signal.throwIfAborted(),
          autoVerify: () => latestSettings.current.autoVerify,
        }, requested)
        signal.throwIfAborted()
        const localOutcome = r.stopped || r.testFailed ? "failed" : r.testPassed || (!requested && !r.changes.length) ? "completed" : "unverified"
        setVerdict(r.testPassed ? "passed" : r.testFailed ? "failed" : "blocked")
        return { ...r, localOutcome }
      } finally { await step({ tool: "close" }) }
    }
    return runAgentWithTools(workspaceRoot, initialMessages, async (conversation) => {
      const withDepth = applyThinkingDepthToMessages(conversation as any[], thinkingDepth)
      const result = await AgentBridge.askLocalAI(sanitizeToolMessageOrder(withDepth) as any, { structured: false, repeat_penalty: 1.15, max_tokens: thinkingDepthMaxTokens(thinkingDepth), thinkingDepth } as any)
      if (!result.success) throw new Error(result.error || "Local Ollama request failed")
      return toAgentModelReply(String(result.text || result.content || ""))
    }, LOCAL_OLLAMA_NUM_CTX)
  }

  const runAzureAgent = (workspaceRoot: string, initialMessages: ChatMessage[]) =>
    runAgentWithTools(workspaceRoot, initialMessages, async (conversation) => {
      const withDepth = applyThinkingDepthToMessages(conversation as any[], thinkingDepth)
      const response = await fetch("/api/chat", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: sanitizeToolMessageOrder(withDepth),
          model: ALLOWED_CLOUD_MODEL,
          stream: false,
          thinkingDepth,
          max_tokens: thinkingDepthMaxTokens(thinkingDepth),
        }),
        signal: abortControllerRef.current?.signal,
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || `Azure AI Foundry responded with ${response.status}`)
      // Native tool calls returned by the route handler drive the same loop.
      return toAgentModelReply(String(data.response || ""), Array.isArray(data.toolCalls) ? data.toolCalls : undefined)
    }, LOCAL_OLLAMA_LARGE_NUM_CTX)

  /**
   * Runs the on-demand Cloud GPU (Modal, scale-to-zero) agent loop.
   *
   * The request goes through `/api/gpu/chat`, which enforces the Pro Plan GPU
   * quota / Pay-As-You-Go credit gate before waking the GPU, meters only the
   * active execution window (2x markup), and returns the updated usage so the
   * sidebar indicator can refresh.
   */
  const runGpuAgent = (workspaceRoot: string, initialMessages: ChatMessage[]) =>
    runAgentWithTools(workspaceRoot, initialMessages, async (conversation) => {
      setGpuWaking(true)
      try {
        const response = await fetch("/api/gpu/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: sanitizeToolMessageOrder(applyThinkingDepthToMessages(conversation as any[], thinkingDepth)),
            model: "llama3-32b",
            stream: false,
            thinkingDepth,
            max_tokens: thinkingDepthMaxTokens(thinkingDepth),
          }),
          signal: abortControllerRef.current?.signal,
        })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) {
          // Surface the overdue lock (HTTP 402 BILLING_OVERDUE) in the sidebar.
          if (data.code === "BILLING_OVERDUE") {
            setGpuUsage((current) => ({ ...current, locked: true, dueInvoice: data.billing?.dueInvoice ?? current.dueInvoice }))
            throw new Error(String(data.error || "Cloud GPU is paused: an invoice is overdue."))
          }
          // Surface an unconfigured self-hosted GPU (HTTP 503 GPU_NOT_CONFIGURED).
          if (data.code === "GPU_NOT_CONFIGURED") {
            setGpuUsage((current) => ({ ...current, configured: false }))
            throw new Error(String(data.error || "Self-hosted Cloud GPU is not configured."))
          }
          throw new Error(data.error || `Cloud GPU responded with ${response.status}`)
        }
        setGpuUsage((current) => ({
          remainingQuota: typeof data.remainingQuota === "number" ? data.remainingQuota : current.remainingQuota,
          remainingCredits: typeof data.remainingCredits === "number" ? data.remainingCredits : current.remainingCredits,
          usagePercent: typeof data.usagePercent === "number" ? data.usagePercent : current.usagePercent,
          lastBilledAmount: Number(data.billedAmount) || 0,
          lastActiveSeconds: Number(data.activeSeconds) || 0,
          draftAmountUsd: Number(data.billing?.dueInvoice?.amountUsd) || current.draftAmountUsd,
          dueInvoice: data.billing?.dueInvoice ?? null,
          locked: Boolean(data.billing?.locked),
          // Provenance: which model/GPU actually produced this reply.
          servedModel: typeof data.provenance?.servedModel === "string" ? data.provenance.servedModel : current.servedModel,
          gpuType: typeof data.provenance?.gpu === "string" ? data.provenance.gpu : current.gpuType,
          configured: true,
        }))
        return toAgentModelReply(String(data.reply || ""))
      } finally {
        setGpuWaking(false)
      }
    }, LOCAL_OLLAMA_LARGE_NUM_CTX)

  /**
   * Applies a `/api/gpu/invoice*` response to the sidebar billing meter.
   * Shared by the initial load and the `Pay Invoice` action.
   */
  const applyGpuBillingPayload = (data: any) => {
    if (!data || typeof data !== "object") return
    const billing = data.billing ?? {}
    setGpuUsage((current) => ({
      remainingQuota: typeof data.remainingQuota === "number" ? data.remainingQuota : current.remainingQuota,
      remainingCredits:
        typeof data.remainingCredits === "number" ? data.remainingCredits : typeof billing.remainingCredits === "number" ? billing.remainingCredits : current.remainingCredits,
      usagePercent: typeof data.usagePercent === "number" ? data.usagePercent : typeof billing.usagePercent === "number" ? billing.usagePercent : current.usagePercent,
      lastBilledAmount: current.lastBilledAmount,
      lastActiveSeconds: current.lastActiveSeconds,
      draftAmountUsd: typeof data.draftAmountUsd === "number" ? data.draftAmountUsd : current.draftAmountUsd,
      dueInvoice: data.dueInvoice ?? billing.dueInvoice ?? null,
      locked: Boolean(typeof data.locked === "boolean" ? data.locked : billing.locked),
      // Provenance/config never regress to unknown once a payload learns them.
      servedModel: current.servedModel,
      gpuType: current.gpuType,
      configured: typeof data.configured === "boolean" ? data.configured : current.configured,
    }))
  }

  /** Loads the current GPU billing/invoice state (no GPU wake-up). */
  const loadGpuBilling = useCallback(async () => {
    if (latestSettings.current.localOnly) return
    try {
      const response = await fetch("/api/gpu/invoice", { cache: "no-store" })
      const data = await response.json().catch(() => ({}))
      if (response.ok) applyGpuBillingPayload(data)
      // Also learn which model/GPU is configured (provenance, never the URL).
      const capabilities = await fetch("/api/gpu/capabilities", { cache: "no-store" })
      const caps = await capabilities.json().catch(() => ({}))
      if (capabilities.ok) {
        setGpuUsage((current) => ({
          ...current,
          configured: Boolean(caps.available),
          servedModel: typeof caps.model?.servedModel === "string" ? caps.model.servedModel : current.servedModel,
          gpuType: typeof caps.gpu?.type === "string" ? caps.gpu.type : current.gpuType,
        }))
      }
    } catch { /* Billing state is best-effort; the panel falls back to defaults. */ }
  }, [])

  useEffect(() => { void loadGpuBilling() }, [loadGpuBilling])

  /**
   * Releases the idle self-hosted GPU immediately (scale-to-zero). No request is
   * dispatched and nothing is billed; the panel just confirms the GPU is idle.
   */
  const scaleGpuToZero = async () => {
    if (gpuScaling) return
    setGpuScaling(true)
    setGpuBillingNotice(null)
    try {
      const response = await fetch("/api/gpu/chat", { method: "DELETE" })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || `Could not release the GPU (HTTP ${response.status}).`)
      setGpuBillingNotice(String(data.message || "Self-hosted GPU released."))
    } catch (error) {
      setGpuBillingNotice(error instanceof Error ? error.message : "Could not release the GPU.")
    } finally {
      setGpuScaling(false)
    }
  }

  /** Settles the outstanding GPU invoice and clears the billing lock. */
  const payGpuInvoice = async () => {
    if (gpuPaying) return
    // Guest gate: paying an invoice requires an authenticated account.
    if (requireAuth("pay your Cloud GPU invoice")) return
    setGpuPaying(true)
    setGpuBillingNotice(null)
    try {
      const response = await fetch("/api/gpu/invoice/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(gpuUsage.dueInvoice?.invoiceId ? { invoiceId: gpuUsage.dueInvoice.invoiceId } : {}),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || `Invoice payment failed (HTTP ${response.status}).`)
      applyGpuBillingPayload({ ...data, locked: false, dueInvoice: null })
      setGpuBillingNotice(String(data.message || "Invoice paid. Cloud GPU re-enabled."))
    } catch (error) {
      setGpuBillingNotice(error instanceof Error ? error.message : "Invoice payment failed.")
    } finally {
      setGpuPaying(false)
    }
  }

  // --- Deterministic Theme System ---
  useEffect(() => {
    const [p,m] = settings.defaultModel.split("::")
    if (settings.localOnly) abortControllerRef.current?.abort()
    if (settings.localOnly && p !== "Local (Ollama)") {
      setProvider("Local (Ollama)"); setSelectedModel("qwen2.5-coder:3b")
    } else if (m) {
      setProvider(p); setSelectedModel(m)
    } else {
      setProvider("Local (Ollama)"); setSelectedModel("qwen2.5-coder:3b")
    }
  }, [settings.defaultModel, settings.localOnly])

  // --- App Hydration & Persistent Project Loading ---
  useEffect(() => {
    const storedActiveChatId = readStorage("turaen_active_chat") || `chat-${Date.now()}`

    const storedProjects = readStoredJson<Project[]>("turaen_projects", [])
    setProjects(storedProjects)

    // Restore last active project
    const lastActive = readStorage(LAST_PROJECT_KEY)
    if (lastActive && storedProjects.some((p) => p.name === lastActive)) {
      setSelectedProject(lastActive)
    } else if (storedProjects.length > 0) {
      setSelectedProject(storedProjects[0].name)
    }

    const savedSessions = readStoredJson<ChatSession[]>(CHAT_HISTORY_KEY, [])
    setChatSessions(savedSessions)
    setMessages(normalizeMessages(readStoredJson<ChatMessage[]>(CURRENT_CHAT_KEY, [])))
    setActiveChatId(storedActiveChatId)
    setHasHydrated(true)
    if (AgentBridge.isElectron()) void AgentBridge.workspaceStartup().then(startup => {
      if (startup?.preferAstra && isLocalDevEntitlementActive() && !latestSettings.current.localOnly && latestSettings.current.defaultModel === "auto") {
        setProvider("Account")
        setSelectedModel(AZURE_RESPONSES_MODEL_LABEL)
      }
      if (startup?.workspace) {
        const project = { id: startup.workspace, name: "Retry handler", files: [startup.workspace], time: "Just now" }
        setProjects(current => [...current.filter(p => p.id !== project.id), project])
        setSelectedProject(project.name)
      }
    }).catch(err => setError(new Error(`Workspace startup failed: ${err.message}`)))
  }, [])

  useEffect(() => {
    if (hasHydrated) writeStorage("turaen_projects", JSON.stringify(projects))
  }, [projects, hasHydrated])

  useEffect(() => {
    if (hasHydrated && selectedProject) {
      writeStorage(LAST_PROJECT_KEY, selectedProject)
    }
  }, [selectedProject, hasHydrated])

  // Persistence is debounced: the streaming flush calls `setMessages` roughly
  // every animation frame, so writing + sanitizing the whole conversation on
  // every token would jank the UI and hammer storage. We coalesce writes and
  // also persist immediately once a turn finishes (status returns to ready).
  useEffect(() => {
    if (!hasHydrated || !activeChatId) return
    const isStreaming = status === "submitted" || status === "streaming"
    if (!isStreaming) {
      // Settled state (a completed turn, a user edit, an error): write now.
      persistJsonSafe(CURRENT_CHAT_KEY, messages)
      writeStorage("turaen_active_chat", activeChatId)
      return
    }
    const timer = window.setTimeout(() => {
      persistJsonSafe(CURRENT_CHAT_KEY, messages)
      writeStorage("turaen_active_chat", activeChatId)
    }, 800)
    return () => window.clearTimeout(timer)
  }, [messages, activeChatId, hasHydrated, status])

  useEffect(() => {
    const lastMessage = messages[messages.length - 1]
    const isNewUserTurn = lastMessage && lastMessage.role === "user" && lastMessage.id !== lastScrolledMessageIdRef.current
    const streamingJustEnded = prevStatusRef.current !== "ready" && status === "ready"
    const isStreaming = status === "submitted" || status === "streaming"
    // During streaming, keep following tokens while the user is at the bottom.
    // A new user turn or a just-finished stream always snaps to the end.
    const shouldScroll = isNewUserTurn || streamingJustEnded || (isStreaming && stickToBottomRef.current)

    if (shouldScroll && messagesEndRef.current) {
      lastScrolledMessageIdRef.current = lastMessage?.id ?? null
      // Smooth for discrete jumps; instant ("auto") during rapid token streaming
      // so many back-to-back calls do not queue up competing animations.
      if (isNewUserTurn || streamingJustEnded) {
        messagesEndRef.current.scrollIntoView({ behavior: "smooth", block: "end" })
      } else {
        const viewport = chatViewportRef.current
        if (viewport) viewport.scrollTop = viewport.scrollHeight
      }
    }

    prevStatusRef.current = status
  }, [messages, status, activity])

  useEffect(() => {
    if (status !== "submitted" && status !== "streaming") return
    const timer = window.setInterval(() => {
      if (thinkingStartedAtRef.current) {
        setThinkingSeconds(Math.floor((Date.now() - thinkingStartedAtRef.current) / 1000))
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [status])

  useEffect(() => {
    if (!hasHydrated || !activeChatId || messages.length === 0) return
    setChatSessions((previous) => {
      const nextSession: ChatSession = {
        id: activeChatId,
        title: sessionTitle(messages),
        messages,
        updatedAt: Date.now(),
        workspacePath: selectedProject || undefined,
      }
      const withoutCurrent = previous.filter((session) => session.id !== activeChatId)
      const next = [nextSession, ...withoutCurrent].slice(0, 50)
      // Each session carries its full message list. Sanitize every session's
      // messages (cap per-message and per-session) so a single large tool dump
      // can never throw `QuotaExceededError` and break history persistence.
      // `setItemSafe` adds a final quota guard that never throws.
      setItemSafe(
        CHAT_HISTORY_KEY,
        JSON.stringify(sanitizeChatSessionsForStorage(next)),
      )
      return next
    })
  }, [messages, activeChatId, selectedProject, hasHydrated])

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (currentUser) {
        // Anonymous Firebase users are still guests for gating purposes.
        const anonymous = Boolean((currentUser as { isAnonymous?: boolean }).isAnonymous)
        setUserEmail(currentUser.email)
        setUserName(currentUser.displayName || currentUser.email?.split("@")[0] || (anonymous ? "Guest" : "User"))
        const real = !anonymous && Boolean(currentUser.email)
        setIsAuthenticated(real)
        // A real sign-in lifts the 1-prompt guest limit and closes the gate.
        if (real) {
          setGuestPromptCount(0)
          setGuestMode(false)
          try { window.sessionStorage.removeItem(GUEST_MODE_KEY) } catch { /* storage unavailable */ }
        }
      } else {
        setUserEmail(null)
        setUserName(null)
        setIsAuthenticated(false)
      }
      setAuthLoading(false)
    })
    return () => unsubscribe()
  }, [])

  // Local-first onboarding: restore the "continue as guest" decision for this
  // session, and default a brand-new visitor straight into a Guest / Local
  // Workspace session so the workspace (not a login wall) is the first surface.
  // Cleared by a real sign-in above. Local-dev runtimes are already ungated.
  useEffect(() => {
    let restored = false
    try { restored = window.sessionStorage.getItem(GUEST_MODE_KEY) === "1" } catch { /* storage unavailable */ }
    if (restored || isLocalDevEntitlementActive()) {
      setGuestMode(true)
      return
    }
    // Fresh visitor: enter guest mode automatically. Cloud-only actions still
    // raise the contextual gate via `requireCloudAuth`.
    setGuestMode(true)
    try { window.sessionStorage.setItem(GUEST_MODE_KEY, "1") } catch { /* storage unavailable */ }
  }, [])

  // Desktop auth hand-off completion. When the web auth page hands control back
  // through the `turaen://auth-callback` deep link (forwarded by the Electron
  // main process), we establish the server session in this window, mark the
  // workspace authenticated, close the Get Started gate and reset the guest
  // prompt counter so the user lands straight in their signed-in workspace.
  useEffect(() => {
    const bridge = (window as Window & { electronAPI?: { on?: (channel: string, cb: (payload: unknown) => void) => () => void } }).electronAPI
    if (!bridge?.on) return
    let isMounted = true
    const unsubscribe = bridge.on("auth:deep-link", (rawUrl) => {
      if (typeof rawUrl !== "string" || !rawUrl.toLowerCase().startsWith("turaen://")) return
      const queryIndex = rawUrl.indexOf("?")
      const params = new URLSearchParams(queryIndex >= 0 ? rawUrl.slice(queryIndex + 1) : "")
      const idToken = params.get("id_token") || ""
      const email = params.get("email")
      const displayName = params.get("display_name")
      // Establish the server session cookie in the Electron context so any
      // subsequent server-authorized requests are honored.
      const persistSession = idToken
        ? fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ idToken }) }).catch(() => undefined)
        : Promise.resolve(undefined)
      void persistSession.then(() => {
        if (!isMounted) return
        setUserEmail(email ?? null)
        setUserName(displayName || email?.split("@")[0] || "User")
        setIsAuthenticated(true)
        setAuthGateReason(null)
        setGuestPromptCount(0)
        setGuestMode(false)
        try { window.sessionStorage.removeItem(GUEST_MODE_KEY) } catch { /* storage unavailable */ }
        void getPlanState().then((state) => { if (isMounted) setPlan(state) })
      })
    })
    return () => { isMounted = false; try { unsubscribe?.() } catch { /* noop */ } }
  }, [])

  /** Restores the last thinking-depth choice, defaulting to "None". */
  useEffect(() => {
    setThinkingDepth(normalizeThinkingDepth(readStorage("turaen_thinking_depth")))
  }, [])

  const selectThinkingDepth = useCallback((depth: ThinkingDepth) => {
    setThinkingDepth(depth)
    writeStorage("turaen_thinking_depth", depth)
  }, [])

  useEffect(() => {
    if (!workspaceRoot || !AgentBridge.isElectron()) {
      setGitBranch("main")
      setGitStatus(null)
      return
    }
    let active = true
    void AgentBridge.getGitStatus(workspaceRoot).then((result) => {
      if (active) {
        setGitStatus(result)
        setGitBranch(result.branch || "main")
      }
    })
    return () => {
      active = false
    }
  }, [workspaceRoot])

  useEffect(() => {
    if (!workspaceRoot || !AgentBridge.isElectron()) {
      setWorkspaceEntries([])
      return
    }
    let active = true
    void AgentBridge.inspectWorkspace(workspaceRoot).then((result) => {
      if (active && result.success && Array.isArray(result.content)) {
        setWorkspaceEntries(result.content.map((entry) => ({ path: entry.path, isDirectory: entry.isDirectory })))
      }
    })
    return () => {
      active = false
    }
  }, [workspaceRoot])

  /** Flush buffered Ollama tokens into the single live assistant message. */
  const flushLocalStream = useCallback(() => {
    if (localStreamFrameRef.current !== null) {
      cancelAnimationFrame(localStreamFrameRef.current)
      localStreamFrameRef.current = null
    }
    const chunk = localStreamBufferRef.current
    localStreamBufferRef.current = ""
    if (!chunk || localStreamClosedRef.current) return
    const messageId = localStreamMessageIdRef.current || createMessageId()
    localStreamMessageIdRef.current = messageId
    setMessages((current) => {
      const existing = current.find((message) => message.id === messageId)
      if (existing) return current.map((message) => message.id === messageId ? { ...message, content: message.content + chunk } : message)
      return [...current, { id: messageId, role: "assistant", content: chunk }]
    })
  }, [])

  /**
   * Replace the live stream message in place. Reusing the same message id is
   * what keeps one prompt from producing a streamed reply plus a second final
   * reply, and prevents a late token flush from creating an empty trailing turn.
   */
  const finalizeAssistantMessage = useCallback((content: string, meta?: { model?: string; durationSeconds?: number; tokensPerSecond?: number }) => {
    if (localStreamFrameRef.current !== null) {
      cancelAnimationFrame(localStreamFrameRef.current)
      localStreamFrameRef.current = null
    }
    localStreamBufferRef.current = ""
    localStreamClosedRef.current = true
    const streamId = localStreamMessageIdRef.current
    localStreamMessageIdRef.current = null
    const messageId = streamId || createMessageId()
    setMessages((current) => {
      const cleaned = current.filter((message) => message.id === messageId || message.role !== "assistant" || message.content.trim())
      const existingIndex = cleaned.findIndex((message) => message.id === messageId)
      if (existingIndex >= 0) {
        const next = [...cleaned]
        next[existingIndex] = { ...next[existingIndex], content, ...meta }
        return next
      }
      return [...cleaned, { id: messageId, role: "assistant", content, ...meta }]
    })
  }, [])

  const clearInactivityTimer = useCallback(() => {
    if (inactivityTimerRef.current !== null) {
      window.clearTimeout(inactivityTimerRef.current)
      inactivityTimerRef.current = null
    }
  }, [])

  const clearHardTurnTimer = useCallback(() => {
    if (hardTurnTimerRef.current !== null) {
      window.clearTimeout(hardTurnTimerRef.current)
      hardTurnTimerRef.current = null
    }
  }, [])

  const appendStreamNotice = useCallback((notice: string) => {
    const buffered = localStreamBufferRef.current.trim()
    localStreamBufferRef.current = ""
    if (localStreamFrameRef.current !== null) {
      cancelAnimationFrame(localStreamFrameRef.current)
      localStreamFrameRef.current = null
    }
    const streamId = localStreamMessageIdRef.current
    localStreamMessageIdRef.current = null
    setMessages((current) => {
      const existing = streamId ? current.find((m) => m.id === streamId) : undefined
      const base = (existing?.content || buffered || "").trim()
      const nextContent = base ? `${base}\n\n> ${notice}` : notice
      if (existing) {
        return current.map((m) => (m.id === streamId ? { ...m, content: nextContent, model: selectedModel } : m))
      }
      return [...current, { id: createMessageId(), role: "assistant", content: nextContent, model: selectedModel }]
    })
  }, [selectedModel])

  const startHardTurnTimer = useCallback((runId: number) => {
    clearHardTurnTimer()
    hardTurnTimerRef.current = window.setTimeout(() => {
      if (activeRunIdRef.current !== runId) return
      activeRunIdRef.current += 1
      clearInactivityTimer()
      localStreamClosedRef.current = true
      abortControllerRef.current?.abort()
      void AgentBridge.abortLocalAI(); void AgentBridge.abortCloudAI()
      setError(new Error("Turn exceeded maximum execution time (180s)."))
      setStatus("ready")
      setPlanSteps((current) => current.map((step) => (step.state === "running" ? { ...step, state: "failed" } : step)))
      appendStreamNotice("**Execution Timeout:** Turn exceeded the 180-second limit and was stopped. Please retry or switch models.")
    }, 180_000)
  }, [appendStreamNotice, clearHardTurnTimer, clearInactivityTimer])

  const resetInactivityTimer = useCallback((runId: number) => {
    clearInactivityTimer()
    inactivityTimerRef.current = window.setTimeout(() => {
      if (activeRunIdRef.current !== runId) return
      activeRunIdRef.current += 1
      localStreamClosedRef.current = true
      abortControllerRef.current?.abort()
      void AgentBridge.abortLocalAI(); void AgentBridge.abortCloudAI()
      setError(new Error("The model stopped responding (inactivity timeout)."))
      setStatus("ready")
      setPlanSteps((current) => current.map((step) => (step.state === "running" ? { ...step, state: "failed" } : step)))
      appendStreamNotice("**Execution Timeout:** No progress received for 90 seconds. Please retry or switch models.")
    }, 90_000)
  }, [appendStreamNotice, clearInactivityTimer])

  useEffect(() => {
    const unsubscribe = AgentBridge.onLocalToken(({ token, done }) => {
      if (localStreamClosedRef.current) return
      const currentRunId = activeRunIdRef.current
      resetInactivityTimer(currentRunId)

      if (token) {
        const isNewlineToken = /^(?:\\n|\r?\n)+$/.test(token)
        if (isNewlineToken) {
          newlineRunRef.current += (token.match(/\\n|\n/g) || []).length
        } else {
          newlineRunRef.current = 0
        }

        if (newlineRunRef.current >= 18 || /(?:\\n|\r?\n){18,}$/.test(localStreamBufferRef.current + token)) {
          localStreamClosedRef.current = true
          newlineRunRef.current = 0
          console.warn("[LocalStream] Newline repetition guard triggered", {
            model: selectedModel,
            newlineRun: newlineRunRef.current,
          })
          localStreamBufferRef.current = ""
          if (localStreamFrameRef.current !== null) {
            cancelAnimationFrame(localStreamFrameRef.current)
            localStreamFrameRef.current = null
          }
          clearInactivityTimer()
          abortControllerRef.current?.abort()
          void AgentBridge.abortLocalAI(); void AgentBridge.abortCloudAI()
          const streamId = localStreamMessageIdRef.current
          localStreamMessageIdRef.current = null
          setMessages((current) => {
            const existing = streamId ? current.find((m) => m.id === streamId) : undefined
            const cleaned = (existing?.content || "").replace(/(?:\\n|\r?\n|\s)+$/g, "").trim()
            const notice = cleaned
              ? `${cleaned}\n\n*(Stopped: model entered a newline repetition loop. Please retry or ask to write the file directly.)*`
              : "Model entered a newline repetition loop and was stopped. Please retry or ask to write the file directly."
            if (existing) {
              return current.map((m) => (m.id === streamId ? { ...m, content: notice, model: selectedModel } : m))
            }
            return [...current, { id: createMessageId(), role: "assistant", content: notice, model: selectedModel }]
          })
          setPlanSteps((current) => current.map((step) => (step.state === "running" ? { ...step, state: "failed" } : step)))
          setStatus("ready")
          return
        }

        if (!hideToolStreamRef.current) localStreamBufferRef.current += token
      }
      if (done) {
        // Flush the final tokens before the promise resolves; never leave a
        // delayed animation frame that appends a second assistant bubble.
        newlineRunRef.current = 0
        flushLocalStream()
        return
      }
      setStatus("streaming")
      if (localStreamFrameRef.current !== null) return
      localStreamFrameRef.current = requestAnimationFrame(() => {
        window.setTimeout(() => flushLocalStream(), 30)
      })
    })
    return () => {
      unsubscribe()
      clearInactivityTimer()
      if (localStreamFrameRef.current !== null) {
        cancelAnimationFrame(localStreamFrameRef.current)
        localStreamFrameRef.current = null
      }
    }
  }, [clearInactivityTimer, flushLocalStream, resetInactivityTimer])

  const stop = () => {
    activeRunIdRef.current += 1
    clearInactivityTimer()
    clearHardTurnTimer()
    newlineRunRef.current = 0
    abortControllerRef.current?.abort()
    void AgentBridge.abortLocalAI()
    void AgentBridge.abortCloudAI()
    localStreamClosedRef.current = true
    if (localStreamFrameRef.current !== null) {
      cancelAnimationFrame(localStreamFrameRef.current)
      localStreamFrameRef.current = null
    }
    localStreamBufferRef.current = ""
    setPlanSteps((current) => current.map((step) => (step.state === "running" ? { ...step, state: "failed" } : step)))
    setStatus("ready")
  }

  // Only the structured `message` (plus plan/thought metadata) is persisted;
  // raw model JSON is never written into a chat bubble.
  const buildAssistantResponse = (result: AgentRunResult, modelName: string) => {
    const capability = getModelCapabilityProfile(modelName)
    const formatted = result.reply
      ? formatAgentReplyForChat(result.reply, { done: true })
      : stripToolXml(String(result.text || "").trim())
    // When the model was asked to edit files or run commands but made no real
    // tool calls, never accept a fake "completed" claim — surface the truth.
    if (result.noToolCallsExecuted) {
      return `No tool calls executed yet — retrying or inspecting workspace`
    }
    const rawText = String(result.text || "").trim()
    const verifyMatch = rawText.match(/Verification \(`[^`]+`\):[\s\S]*$/)
    let body = formatted || (result.phaseSummaries.length ? result.phaseSummaries.join(" ") : "Step complete.")
    body = stripToolXml(body)
    if (verifyMatch && !body.includes(verifyMatch[0])) {
      body = `${body}\n\n${verifyMatch[0]}`
    }

    // --- Structured Engineering Summary ---
    let summaryBlock = ""
    if (result.changes.length > 0 || result.toolActivity.some((t) => t.type === "verify")) {
      const maxWords = capability.forceSequentialSingleFile ? 180 : 220
      const fileBullets = result.changes
        .map((c, i) => `${i + 1}. \`${c.path}\` — ${c.additions} additions, ${c.deletions} deletions`)
        .join("\n")
      const verifyEntry = result.toolActivity.findLast((t) => t.type === "verify")
      const verifyLine = verifyEntry
        ? `\n### Verification\n\`npx tsc --noEmit\` — ${verifyEntry.detail}`
        : ""
      const wordCount = `${fileBullets}\n${verifyLine}`.split(/\s+/).length
      const truncated = wordCount > maxWords
      summaryBlock = `
### Summary
${fileBullets || "No files were changed."}
${truncated ? `(summary truncated to stay within ${maxWords} words for compact model)` : ""}${verifyLine}`
    }

    const summary = result.phaseSummaries.length ? `\n${result.phaseSummaries.join("\n")}` : ""
    return [body, summaryBlock, summary].filter(Boolean).join("\n").replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "")
  }

  const sendMessage = async (message: any) => {
    if (latestSettings.current.localOnly && provider !== "Local (Ollama)") { setError(new Error("Local-only mode requires an Ollama model.")); return }
    if (requiresProForModel(provider, selectedModel, plan)) { requestUpgrade("Upgrade to use this model."); return }
    const newMessages = [...messages, message]
    setMessages(newMessages)
    setStatus("submitted")
    thinkingStartedAtRef.current = Date.now()
    setThinkingSeconds(0)
    setError(null)
    setLastTelemetry(null)
    localStreamClosedRef.current = false
    hideToolStreamRef.current = provider === "Local (Ollama)" && !shouldUseLocalFastPath(newMessages)
    localStreamBufferRef.current = ""
    localStreamMessageIdRef.current = null
    newlineRunRef.current = 0
    if (localStreamFrameRef.current !== null) {
      cancelAnimationFrame(localStreamFrameRef.current)
      localStreamFrameRef.current = null
    }
    setPlanSteps((current) => current.map((step, index) => ({ ...step, state: index === 0 ? "running" : "pending" })))

    const runId = ++activeRunIdRef.current
    abortControllerRef.current = new AbortController()
    const turnSignal = abortControllerRef.current.signal
    const started = Date.now()
    const emit: EmitActivity = event => {
      if (turnSignal.aborted || activeRunIdRef.current !== runId) return
      resetInactivityTimer(runId)
      setActivity(current => {
        const turn = current[message.id] || { root: workspaceRoot, started, events: [] }
        return { ...current, [message.id]: { ...turn, events: mergeEvent(turn.events, event) } }
      })
    }
    activityEmitter.current = emit
    const finishActivity = () => {
      const ended = Date.now()
      setActivity(current => {
        const turn = current[message.id]
        if (!turn || turn.ended !== undefined) return current
        return { ...current, [message.id]: { ...turn, ended, events: turn.events.map(e => e.state === "active" ? { ...e, ended, state: "interrupted" } : e) } }
      })
    }
    turnSignal.addEventListener("abort", finishActivity, { once: true })
    const metricsStart = performance.now()
    let outcome: "completed" | "failed" | "cancelled" = "completed"
    resetInactivityTimer(runId)
    startHardTurnTimer(runId)

    try {
      const providerKey = selectedModel.startsWith("OpenAI")
        ? "turaen_openai_api_key"
        : selectedModel.startsWith("Anthropic")
        ? "turaen_anthropic_api_key"
        : "turaen_google_api_key"
      const storedApiKey = (provider === "BYOK" ? readStorage(providerKey) : readStorage("turaen_api_key")) || ""

      // Local Ollama runs only inside the desktop shell, where the Electron main
      // process owns the localhost connection. In the browser build (or when the
      // desktop bridge is missing) there is nothing serving localhost, so surface
      // an actionable error instead of falling through to the cloud route and
      // returning a confusing "enter your API key" message.
      if (provider === "Local (Ollama)" && !AgentBridge.isElectron()) {
        throw new Error(
          "Local AI models require the Turaen desktop app. Open Turaen on your computer and make sure Ollama is running, or switch to a Cloud model.",
        )
      }

      if (provider === "Local (Ollama)" && AgentBridge.isElectron()) {
        const currentProject = projects.find((p) => p.name === selectedProject)
        const currentPath = currentProject?.files[0]
        if (!currentPath && !shouldUseLocalFastPath(newMessages)) throw new Error("Please select a workspace folder first.")

        const localResult = await runLocalAgent(currentPath || "", newMessages)
        if (activeRunIdRef.current !== runId) return
        setWorkspaceChanges((current) => [
          ...localResult.changes,
          ...current.filter((item) => !localResult.changes.some((next) => next.path === item.path)),
        ])

        const duration = Math.max(1, Math.round((Date.now() - (thinkingStartedAtRef.current || Date.now())) / 1000))
        const responseText = buildAssistantResponse(localResult, selectedModel)
        const seconds = Math.max(0.1, (Date.now() - (thinkingStartedAtRef.current || Date.now())) / 1000)
        const tokPerSecond = Math.max(1, Math.round((responseText.length / 4) / seconds))
        finalizeAssistantMessage(responseText, { model: selectedModel, durationSeconds: duration, tokensPerSecond: tokPerSecond })
        setLastTelemetry({ seconds, tokPerSecond, hardware: "local" })
        setStatus("ready")
        if (!localResult.noToolCallsExecuted) {
          setPlanSteps((current) => current.map((step) => ({ ...step, state: localResult.localOutcome === "failed" ? "failed" : localResult.localOutcome === "unverified" ? "pending" : "completed" })))
        }
        return
      }

      if (provider === "Hosted Ollama") {
        if (!isAuthenticated) throw new Error("Sign in to use Turaen's hosted Ollama worker.")
        if (!await requestApproval("Send this prompt to Azure Ollama?", `Only send public task descriptions. This excludes conversation history and repository context.\n\n${message.content}`)) {
          outcome = "cancelled"
          setPlanSteps([]); setStatus("ready"); return
        }
        turnSignal.throwIfAborted()
        const data = await observe(emit, { kind: "thinking" }, () => workspaceCloudRequest("ollama",{signal:turnSignal,body:{consent:true,requestId:crypto.randomUUID(),prompt:message.content}}))
        if (typeof data.response !== "string" || !data.response.trim()) throw new Error("The hosted Ollama worker returned no response.")
        if (turnSignal.aborted || activeRunIdRef.current !== runId) return
        finalizeAssistantMessage(data.response, {model:data.model ?? selectedModel})
        setPlanSteps([])
        setStatus("ready")
        return
      }
      const isAzureModel =
        provider === "Account" ||
        isAzureFoundryModel(selectedModel) ||
        isAstraModel(selectedModel)

      // ---- Cloud GPU (Modal, scale-to-zero) via /api/gpu/chat ----
      // Placed before the Azure branch: the GPU model is its own provider and
      // must never fall through to the Foundry or BYOK paths.
      if (isGpuModel) {
        const currentGpuProject = projects.find((p) => p.name === selectedProject)
        const gpuPath = currentGpuProject?.files[0]
        if (!gpuPath) throw new Error("Please select a workspace folder first.")

        const gpuResult = await runGpuAgent(gpuPath, newMessages)
        if (activeRunIdRef.current !== runId) return
        setWorkspaceChanges((current) => [
          ...gpuResult.changes,
          ...current.filter((item) => !gpuResult.changes.some((next) => next.path === item.path)),
        ])
        const gpuDuration = Math.max(1, Math.round((Date.now() - (thinkingStartedAtRef.current || Date.now())) / 1000))
        const gpuResponseText = buildAssistantResponse(gpuResult, selectedModel)
        const gpuSeconds = Math.max(0.1, (Date.now() - (thinkingStartedAtRef.current || Date.now())) / 1000)
        const gpuTokPerSecond = Math.max(1, Math.round((gpuResponseText.length / 4) / gpuSeconds))
        finalizeAssistantMessage(gpuResponseText, { model: selectedModel, durationSeconds: gpuDuration, tokensPerSecond: gpuTokPerSecond })
        setLastTelemetry({ seconds: gpuSeconds, tokPerSecond: gpuTokPerSecond, hardware: "cloud-gpu" })
        setStatus("ready")
        setPlanSteps((current) => current.map((step) => ({ ...step, state: "completed" })))
        return
      }

      if (isAzureModel && AgentBridge.isElectron()) {
        const currentProject = projects.find((p) => p.name === selectedProject)
        const currentPath = currentProject?.files[0]
        if (!currentPath) throw new Error("Please select a workspace folder first.")

        if (isAstraModel(selectedModel)) {
          const signal = abortControllerRef.current!.signal
          const result = await runAstraWorkspace(currentPath, toModelMessages(newMessages.slice(-8)), signal, emit, async (kind, detail) => !needsApproval(kind, detail) || await requestApproval(
            kind === "file" ? "Approve file change" : "Approve terminal command", detail), () => latestSettings.current.autoVerify,
            () => { if (!signal.aborted && activeRunIdRef.current === runId) resetInactivityTimer(runId) })
          if (activeRunIdRef.current !== runId) return
          finalizeAssistantMessage(result, { model: AZURE_RESPONSES_MODEL })
          setStatus("ready")
          setPlanSteps(current => current.map(step => ({ ...step, state: "completed" })))
          return
        }
        const azureResult = await runAzureAgent(currentPath, newMessages)
        if (activeRunIdRef.current !== runId) return
        setWorkspaceChanges((current) => [
          ...azureResult.changes,
          ...current.filter((item) => !azureResult.changes.some((next) => next.path === item.path)),
        ])
        const duration = Math.max(1, Math.round((Date.now() - (thinkingStartedAtRef.current || Date.now())) / 1000))
        const responseText = buildAssistantResponse(azureResult, selectedModel)
        const seconds = Math.max(0.1, (Date.now() - (thinkingStartedAtRef.current || Date.now())) / 1000)
        const tokPerSecond = Math.max(1, Math.round((responseText.length / 4) / seconds))
        finalizeAssistantMessage(responseText, { model: selectedModel, durationSeconds: duration, tokensPerSecond: tokPerSecond })
        setLastTelemetry({ seconds, tokPerSecond, hardware: "cloud" })
        setStatus("ready")
        setPlanSteps((current) => current.map((step) => ({ ...step, state: "completed" })))
        return
      }

      // Cloud Azure or Fallback API
      const res = await observe(emit, { kind: "thinking" }, () => fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": storedApiKey,
        },
        body: JSON.stringify({
          messages: applyThinkingDepthToMessages(toModelMessages(newMessages) as any[], thinkingDepth),
          model: selectedModel,
          stream: false,
          thinkingDepth,
          // Reasoning effort maps Low/Medium/High onto GPT-6.2 Astra's
          // `reasoning.effort` field; other models ignore this field.
          reasoningEffort: astraReasoningEffort(thinkingDepth),
          max_tokens: thinkingDepthMaxTokens(thinkingDepth),
        }),
        signal: turnSignal,
      }), r => ({ success: r.ok }))

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData.error || `Server responded with ${res.status}`)
      }

      const data = await res.json()
      if (activeRunIdRef.current !== runId) return
      const duration = Math.max(1, Math.round((Date.now() - (thinkingStartedAtRef.current || Date.now())) / 1000))
      const cloudReply = toAgentModelReply(String(data.response || ""))
      const responseText = buildAssistantResponse(
        { text: String(data.response || ""), applied: [], phaseSummaries: [], changes: [], toolActivity: [], reply: cloudReply.parsed },
        selectedModel,
      )
      const seconds = Math.max(0.1, (Date.now() - (thinkingStartedAtRef.current || Date.now())) / 1000)
      const tokPerSecond = Math.max(1, Math.round((String(data.response || "").length / 4) / seconds))
      finalizeAssistantMessage(responseText, { model: selectedModel, durationSeconds: duration, tokensPerSecond: tokPerSecond })
      setLastTelemetry({ seconds, tokPerSecond, hardware: "cloud" })
      setStatus("ready")
      setPlanSteps((current) => current.map((step) => ({ ...step, state: "completed" })))
    } catch (err: any) {
      outcome = "failed"
      if (activeRunIdRef.current !== runId) return
      if (err.upgradeTier === "pro") requestUpgrade(err.message)
      if (err.name === "AbortError") {
        localStreamClosedRef.current = true
        setStatus("ready")
        return
      }
      setError(err)
      setStatus("error")
      setPlanSteps((current) => current.map((step) => ({ ...step, state: "failed" })))
      finalizeAssistantMessage(`**Execution Error:** ${err.message}`, { model: selectedModel })
    } finally {
      turnSignal.removeEventListener("abort", finishActivity)
      finishActivity()
      if (isAuthenticated && latestSettings.current.shareTaskMetrics && !latestSettings.current.localOnly) {
        void workspaceCloudRequest("telemetry", {body:{
          eventId:crypto.randomUUID(),execution:provider === "Local (Ollama)" ? "local" : "cloud",
          outcome:turnSignal.aborted || activeRunIdRef.current !== runId ? "cancelled" : outcome,durationMs:Math.round(performance.now()-metricsStart)
        }}).catch(()=>console.warn("Task metrics were not recorded."))
      }
      if (activeRunIdRef.current === runId) {
        clearInactivityTimer()
        clearHardTurnTimer()
        setPlanSteps((current) => current.map((step) => (step.state === "running" ? { ...step, state: "completed" } : step)))
        setStatus((current) => (current === "submitted" || current === "streaming" ? "ready" : current))
      }
    }
  }

  const handleCustomSubmit = (e?: React.FormEvent, contentOverride?: string) => {
    if (e) e.preventDefault()
    // Re-entrancy guard: a turn is already in flight. Pressing Enter or double
    // tapping send must never launch a second concurrent run (which previously
    // raced `activeRunIdRef` and left the composer stuck on "Thinking…").
    if (status === "submitted" || status === "streaming") return
    const content = contentOverride ?? localInput
    if (provider === "Hosted Ollama" && (workspaceMentions.length || attachedFiles.length || pastedImages.length)) {
      setError(new Error("Hosted Ollama sends only the current typed prompt. Remove attachments and file mentions before sending.")); return
    }
    if (!content.trim() && pastedImages.length === 0 && attachedFiles.length === 0 && workspaceMentions.length === 0) return
    // Local work never requires an account. Only a cloud-routed turn does — so a
    // guest who still has a cloud provider selected is asked to sign in *here*,
    // contextually, rather than at the door.
    if (provider !== "Local (Ollama)" && provider !== "Offline" && requireCloudAuth("run frontier cloud models")) return
    // Guest activity counter (never blocks execution; drives the soft nudge pill).
    if (guardGuestPrompt()) return
    // Free-plan monthly quota guard: once the quota units are exhausted, block the
    // turn and route the user to the upgrade flow (never a dead-end message).
    if (!isPro(plan) && !hasUnlimitedQuota(plan) && remainingQuotaUnits <= 0) {
      requestUpgrade("Your monthly quota is exhausted. Upgrade to keep building.")
      return
    }
    if (!canAttachFiles(workspaceMentions.length + attachedFiles.length, plan)) { requestUpgrade("Free plans can attach up to 2 files per prompt."); return }
    const typedCommand = content.trim().match(/^\/\S+/)?.[0]
    if (typedCommand && requiresProForSlashCommand(typedCommand, plan)) { requestUpgrade(`${typedCommand} is included with Turaen Pro.`); return }

    // Layer 1: Pre-Flight Prompt Guard — analyze before dispatching.
    const currentProject = projects.find((p) => p.name === selectedProject)
    const workspaceName = currentProject?.name || selectedProject || "workspace"
    const readiness = analyzePromptReadiness(content, selectedModel, pastedImages.length > 0 || attachedFiles.length > 0)

    if ((readiness.risk === "medium" || readiness.risk === "high") && !preFlightPrompt) {
      setPreFlightRisk(readiness)
      setPreFlightPrompt(content)
      return // Show inline banner; wait for user to Refine & Send or Send Anyway
    }

    // Clear any pre-flight state and dispatch.
    setPreFlightRisk(null)
    setPreFlightPrompt(null)
    // A real prompt always leaves the fresh welcome view and shows the thread.
    setFreshWelcome(false)

    setPlanSteps(makePlan(content.trim() || "Review the attached files and images"))
    setInspectorOpen(true)
    setInspectorTab("plan")

    sendMessage({
      id: createMessageId(),
      role: "user",
      content: [
        content,
        ...workspaceMentions.map((file) => `[Workspace file: ${file.path}]\n${file.content || ""}`),
        ...attachedFiles.map((name) => `[Attached file: ${name}]`),
      ]
        .filter(Boolean)
        .join("\n\n"),
      // Record the model + depth used for THIS turn so the quota meter computes
      // from what was actually spent, not the currently-selected model.
      model: selectedModel,
      thinkingDepth,
      quotaCost: requestQuotaCost(selectedModel, provider, thinkingDepth),
      // Images travel as real vision attachments, not Markdown placeholders, so
      // every transport (Foundry, local Ollama, /api/chat) receives the pixels.
      attachments: pastedImages.length ? pastedImages : undefined,
    })
    setLocalInput("")
    if (textareaRef.current) textareaRef.current.style.height = ""
    setPastedImages([])
    setAttachedFiles([])
    setWorkspaceMentions([])
  }

  /** Refine the flagged prompt and dispatch immediately. */
  const handleRefineAndSend = () => {
    if (!preFlightPrompt) return
    const currentProject = projects.find((p) => p.name === selectedProject)
    const workspaceName = currentProject?.name || selectedProject || "workspace"
    const refined = refinePromptForExecution(preFlightPrompt, workspaceName, selectedModel)
    setPreFlightRisk(null)
    setPreFlightPrompt(null)
    setLocalInput(refined)
    // Set textarea value directly for immediate display
    if (textareaRef.current) {
      textareaRef.current.value = refined
      resizeTextarea(textareaRef.current)
    }
    // Dispatch the refined prompt.
    handleCustomSubmit(undefined, refined)
  }

  /** Send the original flagged prompt unmodified. */
  const handleSendAnyway = () => {
    setPreFlightRisk(null)
    const original = preFlightPrompt ?? ""
    setPreFlightPrompt(null)
    setLocalInput(original)
    // Set textarea value directly for immediate display
    if (textareaRef.current) {
      textareaRef.current.value = original
      resizeTextarea(textareaRef.current)
    }
    handleCustomSubmit(undefined, original)
  }

  /** Dismiss the pre-flight banner without sending. */
  const handleDismissPreFlight = () => {
    setPreFlightRisk(null)
    setPreFlightPrompt(null)
  }

  /** Refine any rough prompt in the composer into an execution-ready spec. */
  const handleRefinePrompt = () => {
    if (!localInput.trim()) return
    const currentProject = projects.find((p) => p.name === selectedProject)
    const workspaceName = currentProject?.name || selectedProject || "workspace"
    const refined = refinePromptForExecution(localInput, workspaceName, selectedModel)
    setLocalInput(refined)
    // Set textarea value directly for immediate display and auto-resize
    if (textareaRef.current) {
      textareaRef.current.value = refined
      resizeTextarea(textareaRef.current)
    }
  }

  const startNewChat = () => {
    stop()
    const nextChatId = `chat-${Date.now()}`
    setActiveChatId(nextChatId)
    setMessages([])
    setLocalInput("")
    // A new session returns to the fresh welcome/landing view.
    setFreshWelcome(true)
    setShowRecentSessions(false)
    writeStorage(CURRENT_CHAT_KEY, "[]")
    writeStorage("turaen_active_chat", nextChatId)
  }

  const openChat = (session: ChatSession) => {
    stop()
    setActiveChatId(session.id)
    setMessages(normalizeMessages(session.messages))
    setLocalInput("")
    // Opening a session deliberately leaves the fresh welcome view.
    setFreshWelcome(false)
    if (session.workspacePath && projects.some((p) => p.name === session.workspacePath)) {
      setSelectedProject(session.workspacePath)
    }
    persistJsonSafe(CURRENT_CHAT_KEY, session.messages)
    writeStorage("turaen_active_chat", session.id)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const activeItems = mentionMode === "mention"
      ? workspaceEntries.filter((entry) => entry.path.toLowerCase().includes(mentionQuery.toLowerCase()))
      : slashCommands.filter((item) => item.command.startsWith(`/${mentionQuery.toLowerCase()}`))
    if (mentionMode && activeItems.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault()
        setMentionIndex((index) => (index + 1) % activeItems.length)
        return
      }
      if (e.key === "ArrowUp") {
        e.preventDefault()
        setMentionIndex((index) => (index - 1 + activeItems.length) % activeItems.length)
        return
      }
      if (e.key === "Escape") {
        e.preventDefault()
        setMentionMode(null)
        return
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault()
        if (mentionMode === "mention") void selectWorkspaceMention(activeItems[mentionIndex] as WorkspaceMention)
        else selectSlashCommand(activeItems[mentionIndex] as (typeof slashCommands)[number])
        return
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      // Enter during an in-flight turn must not re-submit; the composer's send
      // control is the Stop button in that state.
      if (status === "submitted" || status === "streaming") return
      handleCustomSubmit()
    }
  }

  const selectWorkspaceMention = async (entry: WorkspaceMention) => {
    if (entry.isDirectory) return
    if (!workspaceMentions.some((item) => item.path === entry.path) && !canAttachFiles(workspaceMentions.length + attachedFiles.length + 1, plan)) { requestUpgrade("Free plans can attach up to 2 files per prompt."); return }
    const tokenStart = localInput.lastIndexOf("@")
    const nextInput = `${localInput.slice(0, tokenStart)}@${entry.path} `
    setLocalInput(nextInput)
    setMentionMode(null)
    setMentionQuery("")
    setMentionIndex(0)
    const result = workspaceRoot ? await AgentBridge.readFileInWorkspace(workspaceRoot, entry.path) : { success: false }
    setWorkspaceMentions((current) => current.some((item) => item.path === entry.path)
      ? current
      : [...current, { ...entry, content: result.success ? String(result.content || "") : "" }])
    textareaRef.current?.focus()
  }

  const executeGitWorkflow = async (mode: "commit" | "pr", request = "") => {
    if (!workspaceRoot) {
      setError(new Error("Please select a workspace folder first."))
      setStatus("error")
      return
    }
    setStatus("submitted")
    setError(null)
    try {
      let statusResult = await AgentBridge.getGitStatus(workspaceRoot)
      if (!statusResult.success) throw new Error(statusResult.error || "Could not read Git status.")
      let branch = statusResult.branch || "main"
      if (mode === "pr" && (branch === "main" || branch === "master" || branch === "detached")) {
        const branchPrefix = /\b(fix|bug|error)\b/i.test(request) ? "fix" : /\b(refactor|cleanup)\b/i.test(request) ? "refactor" : "feat"
        const branchResult = await AgentBridge.createGitBranch(workspaceRoot, `turaen/${branchPrefix}-${Date.now()}`)
        if (!branchResult.success) throw new Error(branchResult.error || "Could not create a Pull Request branch.")
        branch = branchResult.branch
      }
      const diffResult = await AgentBridge.getGitDiff(workspaceRoot)
      const hasChanges = Boolean(statusResult.dirty || diffResult.diff?.trim())
      const prefix = /\b(fix|bug|error)\b/i.test(request) ? "fix" : /\b(refactor|cleanup)\b/i.test(request) ? "refactor" : "feat"
      const subject = request.replace(/^\/(commit|pr)\b/i, "").replace(/\s+/g, " ").trim().slice(0, 72) || (mode === "pr" ? "ship workspace changes" : "update workspace")
      const commitMessage = `${prefix}: ${subject}`
      let commitResult: any = { success: true, hash: "", message: commitMessage }
      if (hasChanges) {
        commitResult = await AgentBridge.commitGit(workspaceRoot, commitMessage)
        if (!commitResult.success) throw new Error(commitResult.error || "Could not create the Git commit.")
      }
      const pushResult = await AgentBridge.pushGit(workspaceRoot, branch)
      if (!pushResult.success) throw new Error(pushResult.error || "Could not push the Git branch.")
       let response = `Committed **${commitMessage}**${commitResult.hash ? ` (${commitResult.hash})` : ""} and pushed \`${branch}\`.`
      if (mode === "pr") {
        const prResult = await AgentBridge.createGitHubPullRequest(workspaceRoot, { title: commitMessage, body: `## Summary\n\n${commitMessage}\n\nCreated by Turaen from the desktop workspace.`, head: branch, base: "main" })
        if (!prResult.success) throw new Error(prResult.error || "Could not open the Pull Request.")
        setGitPullRequestUrl(prResult.url)
        response += `\n\n[Open Pull Request #${prResult.number}](${prResult.url})`
      }
      statusResult = await AgentBridge.getGitStatus(workspaceRoot)
      setGitStatus(statusResult)
      setGitBranch(statusResult.branch || branch)
      setInspectorOpen(true)
      setInspectorTab("changes")
      setMessages((current) => [...current, { id: createMessageId(), role: "assistant", content: response }])
      setStatus("ready")
    } catch (workflowError) {
      const message = workflowError instanceof Error ? workflowError.message : "Git workflow failed."
      setError(new Error(message))
      setMessages((current) => [...current, { id: createMessageId(), role: "assistant", content: `**Git Error:** ${message}` }])
      setStatus("error")
      setPlanSteps((current) => current.map((step) => ({ ...step, state: "failed" })))
    }
  }

  const selectSlashCommand = (item: (typeof slashCommands)[number]) => {
    if (requiresProForSlashCommand(item.command, plan)) { requestUpgrade(`${item.command} is included with Turaen Pro.`); return }
    if (item.command === "/commit" || item.command === "/pr") {
      setLocalInput("")
      setMentionMode(null)
      void executeGitWorkflow(item.command.slice(1) as "commit" | "pr", item.command)
      return
    }
    if (item.command === "/clear") {
      startNewChat()
      setMentionMode(null)
      return
    }
    if (item.command === "/nightshift") {
      setNightShiftOpen(true)
      setMentionMode(null)
      return
    }
    const lineStart = Math.max(localInput.lastIndexOf("\n"), localInput.lastIndexOf(" ")) + 1
    setLocalInput(`${localInput.slice(0, lineStart)}${item.command} `)
    setMentionMode(null)
    setMentionQuery("")
    setMentionIndex(0)
    textareaRef.current?.focus()
  }

  const resizeTextarea = useCallback((element: HTMLTextAreaElement | null) => {
    if (!element) return
    element.style.height = "0px"
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`
  }, [])

  useEffect(() => {
    resizeTextarea(textareaRef.current)
  }, [localInput, resizeTextarea])

  const handleComposerChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = event.target.value
    setLocalInput(value)
    resizeTextarea(event.currentTarget)
    const cursor = event.target.selectionStart
    const beforeCursor = value.slice(0, cursor)
    const mentionMatch = /(?:^|\s)@([^\s]*)$/.exec(beforeCursor)
    const commandMatch = /(?:^|\s)\/([^\s]*)$/.exec(beforeCursor)
    if (mentionMatch) {
      setMentionMode("mention")
      setMentionQuery(mentionMatch[1])
      setMentionIndex(0)
    } else if (commandMatch) {
      setMentionMode("command")
      setMentionQuery(commandMatch[1])
      setMentionIndex(0)
    } else {
      setMentionMode(null)
    }
  }

  const handleFolderSelect = async () => {
    try {
      if (AgentBridge.isElectron()) {
        const result = await AgentBridge.selectDirectory()
        if (result.success && result.path) {
          if (editingProject) {
            setDraftProjectFolders((current) =>
              current.includes(result.path!) ? current : [...current, result.path!]
            )
            return
          }
          const folderName = result.path.split(/[/\\]/).pop() || result.path
          const newProject: Project = {
            id: createMessageId(),
            name: folderName,
            files: [result.path],
            time: "Just now",
          }
          setProjects((prev) => [...prev.filter((p) => p.name !== folderName), newProject])
          setSelectedProject(newProject.name)
        }
      } else if ("showDirectoryPicker" in window) {
        const directoryHandle = await (window as any).showDirectoryPicker({ mode: "read" })
        const newProject: Project = {
            id: createMessageId(),
          name: directoryHandle.name,
          files: [],
          time: "Just now",
        }
        setProjects((prev) => [...prev.filter((p) => p.name !== directoryHandle.name), newProject])
        setSelectedProject(newProject.name)
      } else {
        folderInputRef.current?.click()
      }
    } catch (err) {
      console.log("Folder selection cancelled", err)
    }
  }

  const handleFolderFallback = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const folderName = file.webkitRelativePath.split(/[\\/]/)[0] || file.name
    const project: Project = { id: Date.now().toString(), name: folderName, files: [], time: "Just now" }
    setProjects((previous) => [...previous.filter((item) => item.name !== folderName), project])
    setSelectedProject(folderName)
    event.target.value = ""
  }

  const openProjectEditor = (project: Project) => {
    setEditingProject(project)
    setDraftProjectName(project.name)
    setDraftProjectFolders(project.files)
  }

  const saveProjectEditor = () => {
    if (!editingProject) return
    const name = draftProjectName.trim() || editingProject.name
    setProjects((current) =>
      current.map((project) => (project.id === editingProject.id ? { ...project, name, files: draftProjectFolders } : project))
    )
    if (selectedProject === editingProject.name) setSelectedProject(name)
    setEditingProject(null)
  }

  // Model Choices with Auto-Discovery of Local Models (References 4 & 5)
  const defaultLocalModelChoices: ModelChoice[] = [
    { value: "Local (Ollama)::qwen2.5-coder:3b", label: "qwen2.5-coder:3b", provider: "Local", detail: "3B lightweight · Local Engine", badge: "Free" },
    { value: "Local (Ollama)::qwen3:8b", label: "qwen3:8b", provider: "Local", detail: "8B parameters · Local Engine", badge: "PRO" },
    { value: "Local (Ollama)::qwen2.5-coder:7b", label: "qwen2.5-coder:7b", provider: "Local", detail: "7B code specialist · Local Engine", badge: "PRO" },
    { value: "Local (Ollama)::llama3.2:3b", label: "llama3.2:3b", provider: "Local", detail: "3B lightweight · Local Engine", badge: "Local" },
  ]

  const discoveredLocalChoices: ModelChoice[] = installedLocalModels.map((m) => ({
    value: `Local (Ollama)::${m.name}`,
    label: m.name,
    provider: "Local",
    detail: `${(m.sizeBytes / 1024 ** 3).toFixed(1)} GB · Ollama`,
    badge: "Installed",
    installed: true,
  }))

  const combinedLocalChoices: ModelChoice[] = [
    ...discoveredLocalChoices,
    ...defaultLocalModelChoices
      .filter((def) => !discoveredLocalChoices.some((disc) => disc.label === def.label))
      .map((def) => ({ ...def, unavailable: installedLocalModels.length > 0 })),
  ]

  const providerModelOptions: ModelChoice[] = [
    ...combinedLocalChoices,
    {value:"Hosted Ollama::Azure Ollama",label:"Azure Ollama",provider:"Hosted Ollama",detail:"Cloud chat · sends this prompt to the Azure worker, not your workspace."},
    {
      value: `Account::${ALLOWED_CLOUD_MODEL_LABEL}`,
      label: ALLOWED_CLOUD_MODEL_LABEL,
      provider: "Cloud",
      detail: `${AZURE_FOUNDRY_PARAMETER_COUNT} · 1M context · Flash tier`,
      badge: "Free",
    },
    {
      value: `Account::${AZURE_RESPONSES_MODEL_LABEL}`,
      label: AZURE_RESPONSES_MODEL_LABEL,
      provider: "Cloud",
      detail: "200K context · flagship reasoning · Pro only",
      badge: "PRO",
    },
    {
      value: `${GPU_PROVIDER_KEY}::${GPU_MODEL_LABEL}`,
      label: GPU_MODEL_LABEL,
      provider: "Cloud GPU",
      detail: "32B · self-hosted GPU · scale-to-zero · 2x Pay-As-You-Go",
      badge: "PRO",
    },
    { value: "BYOK::OpenAI GPT-4.1", label: "GPT-4.1", provider: "OpenAI", detail: "Bring your own API key", badge: "PRO" },
    { value: "BYOK::Anthropic Claude", label: "Claude", provider: "Anthropic", detail: "Bring your own API key", badge: "PRO" },
  ]

  const currentProviderModel = `${provider}::${selectedModel}`
  /** True when the active selection routes through the on-demand Cloud GPU. */
  const isGpuModel = provider === GPU_PROVIDER_KEY || selectedModel === GPU_MODEL_LABEL
  /**
   * The Get Started gate is shown to guest users when they attempt a gated
   * action (run an AI task, upgrade/purchase a plan, or pay an invoice). The
   * local-dev entitlement bypasses the gate entirely.
   */
  const showAuthGate = Boolean(authGateReason) && !authLoading && !isAuthenticated && !plan.localEntitlement
  /**
   * The full-screen startup gate is deliberately disabled: local-first
   * onboarding drops every visitor straight into an interactive
   * `Guest / Local Workspace` session instead of a premature login wall.
   * Sign-in is requested later, and only contextually — when the user triggers
   * a cloud-dependent action (see `requireCloudAuth`). Kept as a named `false`
   * so the render branch remains self-documenting and the intent is explicit.
   */
  const showStartupGate: boolean = false
  /** Pro Plan GPU usage percentage shown in the sidebar meter. */
  const gpuUsagePercentValue = plan.localEntitlement
    ? 100
    : gpuUsage.usagePercent ||
      (gpuUsage.remainingQuota !== null
        ? Math.min(100, Math.max(0, Math.round(((3600 - gpuUsage.remainingQuota) / 3600) * 100)))
        : 0)

  /* --- Free plan quota meters (Task 3) -------------------------------------
     Quota units consumed scale by model size and thinking depth. The numbers
     below drive the Free-plan sidebar meters and the "next request" preview. */
  const activeRequestCost = requestQuotaCost(selectedModel, provider, thinkingDepth)
  const monthlyQuotaLimit = FREE_MONTHLY_QUOTA_UNITS
  /**
   * Total quota consumed this month, summed from each user turn's recorded cost
   * (falling back to recomputing from that turn's stored model + depth). Recording
   * the cost on the turn is what keeps the meter stable across model switches and
   * accurate across reloads — and it is derived from user turns, so a multi-step
   * agent tool loop within one prompt never double-decrements.
   */
  const consumedQuotaUnits = useMemo(() => {
    let total = 0
    for (const message of messages) {
      if (message.role !== "user") continue
      const recorded = typeof message.quotaCost === "number" && Number.isFinite(message.quotaCost)
        ? message.quotaCost
        : requestQuotaCost(message.model || selectedModel, provider, message.thinkingDepth ?? thinkingDepth)
      if (Number.isFinite(recorded) && recorded > 0) total += recorded
    }
    // Never NaN, never negative, rounded to one decimal for display stability.
    if (!Number.isFinite(total) || total < 0) return 0
    return Math.round(total * 10) / 10
  }, [messages, selectedModel, provider, thinkingDepth])
  const remainingQuotaUnits = Math.max(0, Math.round((monthlyQuotaLimit - consumedQuotaUnits) * 10) / 10)
  const freeQuotaPercentValue = plan.localEntitlement
    ? 100
    : Math.min(100, Math.max(0, Math.round((consumedQuotaUnits / monthlyQuotaLimit) * 100)))

  const selectProviderModel = (value: string) => {
    const separator = value.indexOf("::")
    const nextProvider = value.slice(0, separator)
    const nextModel = value.slice(separator + 2)
    // Just-in-time cloud gate: local Ollama stays frictionless, but frontier
    // cloud models / BYOK / Cloud GPU need an account (they run in the cloud).
    const isCloudChoice =
      nextProvider !== "Local (Ollama)" && nextProvider !== "Offline"
    if (isCloudChoice && requireCloudAuth("use frontier cloud models")) return
    if (settings.localOnly && isCloudChoice) return
    if (requiresProForModel(nextProvider, nextModel, plan)) { requestUpgrade(nextProvider === "BYOK" ? "BYOK cloud providers are included with Turaen Pro." : "This model is a Pro model."); return }
    setProvider(nextProvider)
    setSelectedModel(nextModel)
    update({defaultModel: value})
    if (nextProvider === "Local (Ollama)") void localModelsBridge.load(nextModel)
  }

  const copyResponse = async (message: ChatMessage) => {
    const clean = message.role === "assistant" ? sanitizeAgentChatContent(message.content).content : message.content
    await navigator.clipboard.writeText(clean)
    setCopiedMessageId(message.id)
    window.setTimeout(() => setCopiedMessageId((current) => current === message.id ? null : current), 1600)
  }

  const recordFeedback = async (message: ChatMessage, rating: FeedbackRating, messageIndex: number) => {
    setFeedbackByMessage((current) => ({ ...current, [message.id]: rating }))
    const prompt = [...messages.slice(0, messageIndex)].reverse().find((item) => item.role === "user")
    try {
      await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messageId: message.id,
          conversationId: activeChatId,
          rating,
          model: selectedModel,
          brandContext: activeBrand,
          promptSnippet: String(prompt?.content || "").slice(0, 500),
          responseSnippet: (message.role === "assistant" ? sanitizeAgentChatContent(message.content).content : message.content).slice(0, 1000),
          timestamp: new Date().toISOString(),
        }),
      })
    } catch { /* Feedback remains visually selected if the network is offline. */ }
  }

  const userTurns = messages.filter((message) => message.role === "user")
  const scrollToTurn = (messageId: string) => messageRefs.current[messageId]?.scrollIntoView({ behavior: "smooth", block: "center" })

  // Grouped Projects Tree with Sessions
  const groupedWorkspaces = projects.map((p) => ({
    project: p,
    sessions: chatSessions.filter((s) => s.workspacePath === p.name),
  }))

  const unassignedSessions = chatSessions.filter(
    (s) => !s.workspacePath || !projects.some((p) => p.name === s.workspacePath)
  )

  /** All recent sessions (across projects), newest first, for the welcome view. */
  const recentSessions = useMemo(
    () => [...chatSessions].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6),
    [chatSessions],
  )

  /** Quick starter actions shown on the fresh welcome view. */
  const quickStarters: Array<{ label: string; detail: string; prompt: string }> = [
    { label: "Inspect the workspace", detail: "Map the repo and read the key files.", prompt: "Inspect this workspace, map the repo structure, and summarize the key files." },
    { label: "Fix a bug", detail: "Trace, patch, and verify a failure.", prompt: "Inspect the implementation and its tests. Reproduce a failing test in the terminal, fix the underlying bug without changing the test, then rerun the same test to verify." },
    { label: "Write tests", detail: "Add focused unit tests.", prompt: "Write focused unit tests for the most important module in this workspace and run them." },
    { label: "Refactor a module", detail: "Clean, safe, type-guarded edits.", prompt: "Refactor the largest module in this workspace for clarity without changing behavior, then verify with npx tsc --noEmit." },
  ]

  const runQuickStarter = (prompt: string) => {
    setLocalInput(prompt)
    if (textareaRef.current) {
      textareaRef.current.value = prompt
      resizeTextarea(textareaRef.current)
    }
    textareaRef.current?.focus()
  }

  const renderComposer = () => (
    <>
      {error && provider === "Local (Ollama)" && !settings.localOnly && /ollama|local ai/i.test(error.message) && <div className="mx-auto mb-2 flex max-w-3xl items-center gap-3 text-xs">
        <span>Local inference unavailable? Hosted Ollama sends only your next typed prompt to Azure.</span>
        <button type="button" className="shrink-0 rounded-full border px-3 py-1" onClick={()=>{selectProviderModel("Hosted Ollama::Azure Ollama"); if(isAuthenticated)setError(null)}}>Use hosted Ollama</button>
      </div>}
      {error && !/Ollama|local AI/i.test(error.message) && <p role="alert" className="mx-auto max-w-3xl p-2 text-sm">{error.message}</p>}
      {(voice.notice || voice.transcript) && <div role="status" className="mx-auto flex max-w-3xl items-center gap-3 p-2 text-sm"><span>{voice.notice || voice.transcript}</span><button aria-label="Dismiss voice notification" onClick={voice.dismiss}>×</button></div>}
      {error && /Ollama|local AI/i.test(error.message) && <div role="alert" className="mx-auto mb-3 flex w-full max-w-3xl items-center gap-3 rounded-2xl border border-[var(--turaen-hairline-subtle)] bg-[var(--turaen-surface-muted)] px-4 py-3 text-xs text-[var(--turaen-ink-muted)]"><span className="min-w-0 flex-1">{error.message}</span>{/ECONNREFUSED|timed out|Could not connect|did not become ready/i.test(error.message) && <button type="button" onClick={() => void startOllama()} disabled={startingOllama} className="turaen-action-pill shrink-0 rounded-full px-3 py-1.5 font-medium disabled:opacity-50">{startingOllama ? "Starting…" : "Start Ollama"}</button>}{/not found|not installed|executable/i.test(error.message) && <><button type="button" onClick={() => void browseOllama()} className="shrink-0 rounded-full border border-[var(--turaen-hairline-subtle)] px-3 py-1.5 font-medium">Browse…</button><button type="button" onClick={() => void installOllama()} disabled={installingOllama} className="turaen-action-pill shrink-0 rounded-full px-3 py-1.5 font-medium disabled:opacity-50">{installingOllama ? "Installing…" : "Install Ollama"}</button></>}{/model.*(not found|missing)|pull/i.test(error.message) ? <button type="button" onClick={() => void pullOllamaModel()} className="turaen-action-pill shrink-0 rounded-full px-3 py-1.5 font-medium">Pull Model</button> : !/ECONNREFUSED|timed out|Could not connect|did not become ready|not found|not installed|executable/i.test(error.message) && <button type="button" onClick={retryOllama} className="shrink-0 rounded-full border border-[var(--turaen-hairline-subtle)] px-3 py-1.5 font-medium">Retry</button>}</div>}
      {preFlightRisk && preFlightPrompt && (
        <div className="mx-auto mb-3 flex w-full max-w-3xl items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-[#92400e] font-medium leading-5">{preFlightRisk.reasons[0]}</p>
            {preFlightRisk.reasons.length > 1 && (
              <p className="mt-1 text-[10px] text-[#92400e]/80 leading-4">{preFlightRisk.reasons.slice(1).join(" ")}</p>
            )}
          </div>
          <div className="flex items-start gap-1 shrink-0">
            <button type="button" onClick={handleRefineAndSend} className="turaen-action-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium">Refine &amp; Send</button>
            <button type="button" onClick={handleSendAnyway} className="turaen-hover-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium border border-[var(--turaen-hairline-subtle)] bg-[var(--turaen-surface)] text-[var(--turaen-ink-muted)]">Send Anyway</button>
            <button type="button" onClick={handleDismissPreFlight} className="ml-1 shrink-0 rounded-full p-1 text-[#92400e] hover:bg-amber-100">×</button>
          </div>
        </div>
      )}
      {terminalVisible && (
        <div className="mx-auto mb-3 w-full max-w-3xl">
          <IntegratedTerminalPanel
            cwd={workspaceRoot || undefined}
            workspaceRoot={workspaceRoot || undefined}
            shell={terminalShell}
            fontSize={terminalFontSize}
            onClose={() => setTerminalVisible(false)}
          />
        </div>
      )}

      <div
        className="ideaai-composer turaen-composer-card relative mx-auto w-full max-w-3xl min-w-0 overflow-visible focus-within:ring-1 focus-within:ring-indigo-500/70"
        onDragOver={(event) => { if (event.dataTransfer?.types?.includes("Files")) event.preventDefault() }}
        onDrop={handleComposerDrop}
      >
      <div className="turaen-context-bar mx-auto flex w-full max-w-3xl min-w-0 items-center gap-1.5 px-3 py-1.5 text-[11px] text-[var(--turaen-ink-muted)]">
        <button
          type="button"
          onClick={handleFolderSelect}
          title={workspaceRoot || "Choose project folder"}
          className="inline-flex max-w-[38%] min-w-0 h-[26px] items-center gap-1.5 truncate rounded-lg px-2 py-1 text-[var(--turaen-ink-muted)] transition-colors hover:bg-[var(--turaen-hover)]"
        >
          <FolderOpen size={13} className="shrink-0 text-[var(--turaen-ink-muted)]" strokeWidth={1.5} />
          <span className="truncate font-medium text-[var(--turaen-ink)]">
            {selectedProject || "Choose folder"}
          </span>
        </button>
        <span className="inline-flex shrink-0 h-[26px] items-center gap-1.5 rounded-lg px-2 py-1 text-[var(--turaen-ink-muted)] transition-colors hover:bg-[var(--turaen-hover)]">
          <GitBranchIcon size={12} className="text-[var(--turaen-ink-muted)]" strokeWidth={1.5} />
          <span className="font-medium text-[var(--turaen-ink)]">{gitBranch}</span>
        </span>
        {gitStatus?.repository?.name && <span className="inline-flex min-w-0 max-w-[28%] items-center gap-1.5 truncate rounded-lg px-2 py-1 text-[var(--turaen-ink-muted)]" title={gitStatus.repository.fullName}>
          <span className="truncate font-medium text-[var(--turaen-ink)]">{gitStatus.repository.name}</span>
          {(gitStatus.ahead || gitStatus.behind) ? <span className="shrink-0 text-[10px] text-[var(--turaen-ink-subtle)]">↑{gitStatus.ahead || 0} ↓{gitStatus.behind || 0}</span> : <span className="shrink-0 text-[10px] text-emerald-600 dark:text-emerald-400">synced</span>}
        </span>}

        <button
          type="button"
          onClick={() => setTerminalVisible((visible) => !visible)}
          aria-expanded={terminalVisible}
          className={`ml-auto inline-flex shrink-0 h-[26px] items-center gap-1.5 rounded-lg px-3 py-1 border transition-colors ${
            terminalVisible
              ? "turaen-action-pill border-transparent font-medium"
              : "bg-[var(--turaen-surface)] text-[var(--turaen-ink-muted)] border-[var(--turaen-hairline-subtle)] hover:bg-[var(--turaen-hover)] hover:text-[var(--turaen-ink)]"
          }`}
        >
          <TerminalIcon className="h-3.5 w-3.5" />
          <span>Terminal</span>
        </button>
      </div>

        {(pastedImages.length > 0 || attachedFiles.length > 0 || workspaceMentions.length > 0) && (
          <div className="flex min-w-0 flex-wrap gap-2 px-4 pt-3">
            {pastedImages.map((image, index) => (
              <div key={`image-${index}`} className="relative" title={image.name || `Attached image ${index + 1}`}>
                <img src={image.dataUrl} alt={image.name || "Attached preview"} className="h-12 w-12 rounded-[12px] border border-[var(--turaen-hairline-subtle)] object-cover" />
                <button
                  type="button"
                  onClick={() => setPastedImages((items) => items.filter((_, itemIndex) => itemIndex !== index))}
                  aria-label="Remove image"
                  className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-[#111827] text-white text-xs shadow-sm"
                >
                  ×
                </button>
              </div>
            ))}
            {attachedFiles.map((name, index) => (
              <button
                type="button"
                key={`${name}-${index}`}
                onClick={() => setAttachedFiles((items) => items.filter((_, itemIndex) => itemIndex !== index))}
                className="max-w-full truncate rounded-full border border-[var(--turaen-hairline-subtle)] bg-[var(--turaen-surface-muted)] px-3 py-1 text-xs text-[var(--turaen-ink-muted)]"
              >
                {name} ×
              </button>
            ))}
            {workspaceMentions.map((file) => (
              <button
                type="button"
                key={file.path}
                onClick={() => setWorkspaceMentions((items) => items.filter((item) => item.path !== file.path))}
                className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-[var(--turaen-hairline-subtle)] bg-[var(--turaen-surface-muted)] px-3 py-1 text-xs text-[var(--turaen-ink-muted)]"
                title={file.path}
              >
                <Code2 size={12} className="shrink-0" strokeWidth={1.5} />
                <span className="truncate">@{file.path}</span>
                <span aria-hidden="true">×</span>
              </button>
            ))}
          </div>
        )}

        <textarea
          ref={textareaRef}
          value={localInput}
          onChange={handleComposerChange}
          onPaste={handleImagePaste}
          onKeyDown={handleKeyDown}
          placeholder="Ask anything, @ to mention, / for actions"
          className="block min-h-[88px] max-h-[160px] w-full min-w-0 resize-none overflow-y-auto bg-transparent px-5 py-4 text-sm leading-6 text-[var(--turaen-ink)] outline-none transition-[height] duration-150 ease-out placeholder:text-[var(--turaen-ink-subtle)]"
        />

        {mentionMode && (
          <div className="absolute bottom-[92px] left-3 z-30 max-h-64 w-[min(92%,520px)] overflow-y-auto rounded-2xl border border-[var(--turaen-hairline)] bg-[var(--turaen-surface)] p-1 shadow-2xl">
            {mentionMode === "mention" ? (
              workspaceEntries.filter((entry) => entry.path.toLowerCase().includes(mentionQuery.toLowerCase())).map((entry, index) => (
                <button key={entry.path} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => void selectWorkspaceMention(entry)} className={`turaen-hover-pill flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left ${index === mentionIndex ? "bg-[var(--turaen-hover)]" : ""}`}>
                  <span className="text-xs text-[var(--turaen-ink-subtle)]">{entry.isDirectory ? "DIR" : "FILE"}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-[var(--turaen-ink)]">{entry.path}</span>
                </button>
              ))
            ) : (
              slashCommands.filter((item) => item.command.startsWith(`/${mentionQuery.toLowerCase()}`)).map((item, index) => {
                const Icon = item.icon
                return <button key={item.command} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => selectSlashCommand(item)} className={`turaen-hover-pill flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left ${index === mentionIndex ? "bg-[var(--turaen-hover)]" : ""}`}><Icon size={15} className="text-[var(--turaen-ink-muted)]" strokeWidth={1.5} /><span className="min-w-0"><span className="block text-sm text-[var(--turaen-ink)]">{item.command}</span><span className="block truncate text-xs text-[var(--turaen-ink-subtle)]">{item.description}</span></span></button>
              })
            )}
          </div>
        )}

        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 px-3 pb-3 pt-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => attachmentInputRef.current?.click()}
              title="Attach images or files"
              aria-label="Attach images or files"
              className="turaen-hover-pill grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[var(--turaen-ink-muted)] transition-colors hover:text-[var(--turaen-ink)]"
            >
              <PlusIcon className="h-4 w-4" />
            </button>
            <ProviderModelPicker
              value={
                providerModelOptions.some((item) => item.value === currentProviderModel)
                  ? currentProviderModel
                  : "Local (Ollama)::qwen2.5-coder:3b"
              }
              choices={providerModelOptions.filter(item => !settings.localOnly || item.value.startsWith("Local (Ollama)::"))}
              isCloud={provider !== "Local (Ollama)"}
              thinkingDepth={thinkingDepth}
              onSelectThinkingDepth={selectThinkingDepth}
              onChange={selectProviderModel}
              onOpenManageModels={() => {
                setSettingsTab("provider-local")
                setIsSettingsOpen(true)
              }}
            />
          </div>

          <div className="ml-auto flex min-w-0 max-w-full items-center gap-2">
            <button type="button" className="turaen-voice-pill" title={voice.enabled ? "Voice conversation" : "Open voice setup"} aria-label={voice.phase === "Listening" ? "Finish recording" : voice.phase === "Speaking" ? "Stop speaking" : "Voice conversation"} onClick={voiceAction}>
              <Mic size={14} aria-hidden="true"/>
              {(voice.phase === "Listening" || voice.phase === "Speaking") && <span ref={voice.meter} aria-hidden="true" className="turaen-voice-level"><i/><i/><i/><i/><i/></span>}
              <span>{voice.phase === "Ready" ? "Voice" : `${voice.phase}…`}</span>
            </button>
            {voice.enabled && <button title="Toggle spoken audio" aria-pressed={settings.muted} onClick={()=>update({muted:!settings.muted})} className="turaen-hover-pill rounded-lg px-2 py-1 text-xs">{settings.muted ? "Unmute" : "Mute"}</button>}
            <div className="relative">
              <button type="button" onClick={() => setApprovalMenuOpen((open) => !open)} aria-expanded={approvalMenuOpen} className={`inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--turaen-hover)] ${approvalMode === APPROVAL_AUTONOMY ? "text-amber-600 dark:text-amber-400" : "text-[var(--turaen-ink-muted)] hover:text-[var(--turaen-ink)]"}`}>
                {approvalMode === APPROVAL_MANUAL ? <Hand size={12} strokeWidth={1.5} /> : approvalMode === APPROVAL_AUTONOMY ? <ShieldAlert size={12} strokeWidth={1.5} /> : <ShieldCheck size={12} strokeWidth={1.5} />}
                <span>{approvalMode}</span>
              </button>
              {approvalMenuOpen && <div className="absolute bottom-9 right-0 z-40 w-72 overflow-hidden rounded-2xl border border-[var(--turaen-hairline)] bg-[var(--turaen-surface)] p-1.5 shadow-2xl">
                {[
                  { mode: APPROVAL_MANUAL, icon: Hand, label: APPROVAL_MANUAL, detail: "Ask before editing files or running terminal commands" },
                  { mode: APPROVAL_GUARD, icon: ShieldCheck, label: APPROVAL_GUARD, detail: "Auto-approve safe workspace actions; ask only for high-impact operations" },
                  { mode: APPROVAL_AUTONOMY, icon: ShieldAlert, label: APPROVAL_AUTONOMY, detail: "Direct terminal and file execution without confirmation prompts" },
                ].map((item) => { const Icon = item.icon; return <button key={item.mode} type="button" onClick={() => setExecutionMode(item.mode)} className={`turaen-hover-pill flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${approvalMode === item.mode ? "bg-[var(--turaen-hover)]" : ""}`}><Icon size={16} className={`mt-0.5 shrink-0 ${item.mode === APPROVAL_AUTONOMY ? "text-amber-500" : "text-[var(--turaen-ink-muted)]"}`} strokeWidth={1.5} /><span><span className={`block text-xs font-medium ${item.mode === APPROVAL_AUTONOMY ? "text-amber-600 dark:text-amber-400" : "text-[var(--turaen-ink)]"}`}>{item.label}</span><span className="mt-0.5 block text-[10px] leading-4 text-[var(--turaen-ink-subtle)]">{item.detail}</span></span></button> })}
              </div>}
            </div>
            <button
              type="button"
              // While a turn is active the same control becomes the Stop button,
              // so a single tap during "Thinking…"/streaming cancels the run
              // instead of launching a second concurrent prompt.
              onClick={turnActive ? stop : handleCustomSubmit}
              disabled={
                !turnActive &&
                !localInput.trim() &&
                pastedImages.length === 0 &&
                attachedFiles.length === 0 &&
                workspaceMentions.length === 0
              }
              aria-label={turnActive ? "Stop response" : "Send message"}
              className="turaen-action-pill grid h-9 w-9 shrink-0 place-items-center rounded-full transition-transform active:scale-95 disabled:opacity-30"
            >
              {turnActive ? <StopCircleIcon className="h-4 w-4" /> : <ArrowUpIcon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    </>
  )

  // Never render an empty assistant turn (created by an older stream race).
  const renderedMessages = useMemo(
    () => messages.filter((message) => message.role !== "assistant" || sanitizeAgentChatContent(message.content).content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim().length > 0),
    [messages],
  )

  // A turn is "active" while the model is being asked or is streaming tokens,
  // or while a plan step is still running. During that window the per-message
  // action bar (Copy / Good response / Bad response) stays hidden so the user
  // sees live progress instead of stale copy/feedback affordances.
  const runningStep = planSteps.find((step) => step.state === "running")
  const turnActive = status === "submitted" || status === "streaming" || Boolean(runningStep)
  const last = messages.at(-1)
  const voice = useWorkspaceVoice(activeChatId, status === "submitted" || status === "streaming", status === "ready" && last?.role === "assistant" ? sanitizeAgentChatContent(last.content).content : "", text => handleCustomSubmit(undefined,text))
  const openSettings = (tab:string) => {setSettingsTab(tab); setIsSettingsOpen(true)}
  const voiceAction = () => {
    if (!voice.enabled) {openSettings("voice"); return}
    if (voice.phase === "Speaking" || voice.phase === "Thinking") voice.dismiss()
    else void voice.record()
  }

  // Live activity label: prefer the running plan step's title, then fall back to
  // a phase that matches the engine/transport currently producing the turn.
  const activityLabel = useMemo(() => {
    if (runningStep?.title) return runningStep.title
    if (gpuWaking) return "Waking Cloud GPU…"
    if (status === "streaming") return "Streaming response…"
    if (status === "submitted") return "Thinking…"
    return "Working…"
  }, [runningStep?.title, gpuWaking, status])

  // --- Fresh / logged-out startup gate ---------------------------------------
  // A visitor with no resolved session, no local-dev entitlement and no explicit
  // "continue as guest" choice sees the Get Started surface as the whole app
  // frame. This prevents the workspace from flashing before auth resolves and
  // guarantees the gate reappears the instant a user signs out.
  if (showStartupGate) {
    return (
      <div data-research-lab className="turaen-shell turaen-shell--edge relative h-screen w-full overflow-hidden">
        <div className="turaen-interface ideaai-workspace-frame flex h-full w-full flex-col overflow-hidden">
          <DesktopTitlebar
            projectName={null}
            inspectorOpen={false}
            onToggleSidebar={() => { /* no sidebar before sign-in */ }}
            onToggleInspector={() => { /* no inspector before sign-in */ }}
            onOpenCommandPalette={() => { /* no palette before sign-in */ }}
            isPro={false}
          />
          <div className="relative flex min-h-0 flex-1 items-center justify-center">
            <GetStartedGate
              onAuthenticated={handleGateAuthenticated}
              onContinueAsGuest={continueAsGuest}
              onViewPlans={() => { setSettingsTab("provider-account"); setIsSettingsOpen(true) }}
              reason={null}
            />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      data-research-lab
      className="turaen-shell turaen-shell--edge relative h-screen w-full overflow-hidden"
    >
      <div className="turaen-interface ideaai-workspace-frame flex h-full w-full select-none flex-col overflow-hidden">
      <input type="file" ref={folderInputRef} onChange={handleFolderFallback} className="hidden" />
      <input
        type="file"
        ref={attachmentInputRef}
        accept="image/*,.pdf,.txt,.md,.ts,.tsx,.js,.jsx,.json"
        multiple
        onChange={handleAttachmentChange}
        className="hidden"
      />

      <DesktopTitlebar
        projectName={selectedProject}
        sidebarOpen={sidebarOpen}
        voice={voice.enabled && voice.phase !== "Ready" ? voice.phase+"…" : undefined}
        menus={[
          {label:"Turaen",items:[
            {label:"About Turaen",action:()=>openSettings("about")},{label:"Settings (Ctrl+,)",action:()=>openSettings("appearance")},
            {label:"Voice Setup",action:()=>openSettings("voice")},{label:"Check for Updates",disabled:settings.localOnly,action:()=>{
              const bridge=workspaceBridge()
              if(bridge) void bridge.invoke("updates:check").catch(err=>setError(new Error(err.message)))
              else window.open("https://apps.microsoft.com/detail/9P9SFWQGBSK7","_blank","noopener,noreferrer")
            }}]},
          {label:"View",items:[
            {label:"Toggle Left Sidebar",action:()=>setSidebarOpen(!sidebarOpen)},{label:"Toggle Implementation Plan",action:()=>setInspectorOpen(!inspectorOpen)},
            {label:"Light theme",action:()=>update({theme:"light"})},{label:"Ultra Dark theme",action:()=>update({theme:"dark"})},
            {label:"Inter",action:()=>update({font:"Inter"})},{label:"Turaen Sans",action:()=>update({font:"Turaen Sans"})},
            {label:"Zoom In",disabled:settings.zoom===130,action:()=>update({zoom:stepZoom(settings.zoom,1)})},{label:"Zoom Out",disabled:settings.zoom===100,action:()=>update({zoom:stepZoom(settings.zoom,-1)})}]},
          {label:"Agent",items:[{label:"New Session",action:startNewChat},{label:"Start Voice Conversation",action:voiceAction},
            {label:settings.idleEnabled?"Disable Idle Check-ins":"Enable Idle Check-ins",disabled:!voice.enabled,action:()=>update({idleEnabled:!settings.idleEnabled,idleMinutes:settings.idleMinutes||5})},
            {label:"Night Shift Mode",action:()=>setNightShiftOpen(true)},{label:"Skills",action:()=>setSkillsModalOpen(true)}]},
          {label:"Window",items:[{label:"Toggle Integrated Terminal",action:()=>setTerminalVisible(!terminalVisible)},
            {label:"Command Palette (Ctrl+K)",action:()=>setCommandPaletteOpen(true)},{label:"Reset Panel Layout",action:()=>{setSidebarOpen(true);setInspectorOpen(false);setInspectorTab("plan");setTerminalVisible(false)}}]}
        ]}
        inspectorOpen={inspectorOpen}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
        onToggleInspector={() => setInspectorOpen((open) => !open)}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        isPro={isPro(plan)}
        showSignInPill={!isAuthenticated && !plan.localEntitlement}
        onSignIn={() => setAuthGateReason("sync your work, run cloud models and hand off overnight tasks")}
      />

      <div className="ideaai-workspace-frame relative flex min-h-0 flex-1">
        {/* ========================================================= */}
        {/* SINGLE MINIMALIST LEFT SIDEBAR                            */}
        {/* ========================================================= */}
        {sidebarOpen && (
          <aside className="ideaai-sidebar flex w-[268px] min-w-0 shrink-0 flex-col overflow-hidden border-r border-[var(--turaen-hairline)]">
            <div className="min-h-0 min-w-0 flex-1 space-y-6 overflow-y-auto overflow-x-hidden px-4 pb-4 pt-6">
              {/* Header / Brand */}
              <div className="flex items-center justify-between px-2">
                <button type="button" onClick={startNewChat} className="flex items-center gap-2.5">
                  <IdeaAILogo className="h-5 w-5" />
                  <span className="turaen-sidebar-title text-[13px] font-semibold tracking-tight">
                    Turaen
                  </span>
                </button>
                <button type="button" onClick={() => setSidebarOpen(false)} className="turaen-collapse turaen-hover-pill grid h-7 w-7 place-items-center rounded-lg text-[var(--turaen-ink-subtle)] transition-colors hover:text-[var(--turaen-ink)]" aria-label="Collapse sidebar" title="Collapse sidebar">
                  <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="2.5" y="3" width="15" height="14" rx="3"/><path d="M7 3v14"/><path d="M13.5 8.5 11 10l2.5 1.5"/></svg>
                </button>
              </div>

              {/* Primary Nav Actions */}
              <div className="space-y-0.5">
                {/* + New Session Button: crisp bordered surface pill (theme-aware). */}
                <button
                  type="button"
                  onClick={startNewChat}
                  className="turaen-sidebar-row flex h-[36px] w-full items-center gap-2 rounded-lg border border-[var(--turaen-sidebar-card-border)] bg-[var(--turaen-surface)] px-3 text-button-token font-medium text-[var(--turaen-ink)] transition-colors"
                >
                  <PlusIcon className="h-4 w-4" />
                  <span>New Session</span>
                </button>

                {/* Plans */}
                <button
                  type="button"
                  onClick={() => { setSettingsTab("provider-account"); setIsSettingsOpen(true) }}
                  title={plan.localEntitlement ? "Local development entitlement · unlimited usage" : undefined}
                  className="turaen-sidebar-row flex h-[34px] w-full items-center gap-2.5 rounded-lg px-3 text-[13px] font-medium"
                >
                  <BriefcaseBusiness className="h-4 w-4 shrink-0 text-[var(--turaen-ink-muted)]" strokeWidth={1.5} />
                  <span className="flex-1 text-left">Plans</span>
                  <span className="turaen-sidebar-badge rounded-full px-2 py-0.5 text-[10px] font-medium">{isPro(plan) ? "Pro" : "Free"}</span>
                </button>

                {/* Night Shift */}
                <button
                  type="button"
                  onClick={() => setNightShiftOpen(true)}
                  className="turaen-sidebar-row flex h-[34px] w-full items-center gap-2.5 rounded-lg px-3 text-[13px] font-medium"
                >
                  <Moon className="h-4 w-4 shrink-0 text-[var(--turaen-ink-muted)]" strokeWidth={1.5} />
                  <span className="flex-1 text-left">Night Shift</span>
                  <span className="turaen-sidebar-badge rounded-full px-2 py-0.5 text-[10px] font-medium">
                    Local
                  </span>
                </button>

                {/* Skills */}
                <button
                  type="button"
                  onClick={() => setSkillsModalOpen(true)}
                  className="turaen-sidebar-row flex h-[34px] w-full items-center gap-2.5 rounded-lg px-3 text-[13px] font-medium"
                >
                  <Sparkles className="h-4 w-4 shrink-0 text-[var(--turaen-ink-muted)]" strokeWidth={1.5} />
                  <span className="flex-1 text-left">Skills</span>
                  <span className="turaen-sidebar-badge rounded-full px-2 py-0.5 text-[10px] font-medium">
                    Zero-Egress
                  </span>
                </button>
              </div>

              {/* Grouped Projects Tree */}
              <section className="space-y-2">
                <div className="flex items-center justify-between px-2">
                  <h2 className="turaen-sidebar-section turaen-section-label text-[10px] font-semibold uppercase tracking-[0.14em]">
                    Projects
                  </h2>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const project = projects.find((item) => item.name === selectedProject)
                        if (project) openProjectEditor(project)
                      }}
                      disabled={!projects.length}
                      aria-label="Edit project"
                      title="Edit project"
                      className="turaen-sidebar-row grid h-6 w-6 place-items-center rounded-lg disabled:opacity-30"
                    >
                      ···
                    </button>
                    <button
                      type="button"
                      onClick={handleFolderSelect}
                      aria-label="Add project folder"
                      title="Add folder"
                      className="turaen-sidebar-row grid h-6 w-6 place-items-center rounded-lg"
                    >
                      <PlusIcon className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {projects.length === 0 ? (
                    <p className="turaen-sidebar-section px-2 text-xs">
                      Select a workspace to start.
                    </p>
                  ) : (
                    groupedWorkspaces.map(({ project, sessions }) => {
                      const isSelected = selectedProject === project.name
                      return (
                        <div key={project.id} className="space-y-1">
                          <div
                            data-active={isSelected}
                            className="group turaen-sidebar-row flex items-center justify-between rounded-lg px-2.5 py-1.5"
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedProject(project.name)}
                              className="flex items-center gap-2 truncate text-left text-xs font-medium"
                            >
                              <FolderOpen size={13} className="shrink-0 text-[var(--turaen-ink-muted)]" strokeWidth={1.5} />
                              <span className="truncate">{project.name}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openProjectEditor(project)}
                              className="text-[10px] text-[var(--turaen-ink-subtle)] opacity-0 group-hover:opacity-100 hover:text-[var(--turaen-ink)]"
                            >
                              ···
                            </button>
                          </div>

                          {/* Nested sessions under active project */}
                          {isSelected && sessions.length > 0 && (
                            <div className="turaen-sidebar-divider ml-4 space-y-0.5 border-l pl-2">
                              {sessions.slice(0, 5).map((session) => (
                                <button
                                  key={session.id}
                                  type="button"
                                  onClick={() => openChat(session)}
                                  data-active={activeChatId === session.id}
                                  className="turaen-sidebar-row flex w-full min-w-0 items-center justify-between gap-2 rounded-md py-1 pl-2 pr-2.5 text-left text-[11px]"
                                >
                                  <span title={session.title} className={`min-w-0 flex-1 truncate ${activeChatId === session.id ? "font-medium" : ""}`}>{session.title}</span>
                                  <span className="shrink-0 text-[10px] tabular-nums text-[var(--turaen-ink-subtle)]">
                                    {formatRelativeTimestamp(session.updatedAt)}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })
                  )}
                </div>
              </section>

              {/* Recent Sessions */}
              {unassignedSessions.length > 0 && (
                <section className="space-y-2">
                  <h2 className="turaen-sidebar-section turaen-section-label px-2 text-[10px] font-semibold uppercase tracking-[0.14em]">
                    Recent
                  </h2>
                  <div className="space-y-0.5">
                    {unassignedSessions.slice(0, 10).map((session) => (
                      <button
                        key={session.id}
                        type="button"
                        onClick={() => openChat(session)}
                        data-active={activeChatId === session.id}
                        className="turaen-sidebar-row flex w-full min-w-0 items-center justify-between gap-2 rounded-md py-1.5 pl-2.5 pr-2.5 text-left text-xs"
                      >
                        <span title={session.title} className={`min-w-0 flex-1 truncate ${activeChatId === session.id ? "font-medium" : ""}`}>{session.title}</span>
                        <span className="shrink-0 text-[10px] tabular-nums text-[var(--turaen-ink-subtle)]">
                          {formatRelativeTimestamp(session.updatedAt)}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>

            {/* Sidebar Footer: plan card. Free shows quota meters; Pro shows GPU billing. */}
            <div className="turaen-sidebar-hairline border-t p-3 space-y-1">
              {gpuUsage.locked && isPro(plan) && (
                <div role="alert" className="turaen-billing-locked mb-2 rounded-xl border p-3">
                  <p className="text-[11px] font-semibold text-[var(--turaen-danger-ink)]">Cloud GPU paused</p>
                  <p className="mt-1 text-[10px] leading-4 text-[var(--turaen-danger-muted)]">
                    Invoice <span className="font-medium">{gpuUsage.dueInvoice?.invoiceId ?? "—"}</span> for{" "}
                    <span className="font-medium tabular-nums">${Number(gpuUsage.dueInvoice?.amountUsd ?? 0).toFixed(2)}</span> is overdue
                    {gpuUsage.dueInvoice?.dueDate ? ` (due ${new Date(gpuUsage.dueInvoice.dueDate).toLocaleDateString()})` : ""}.
                  </p>
                  <button
                    type="button"
                    onClick={() => void payGpuInvoice()}
                    disabled={gpuPaying}
                    className="turaen-action-pill mt-2 inline-flex h-[28px] items-center gap-1.5 rounded-full px-3 text-[11px] font-medium transition-opacity disabled:opacity-50"
                  >
                    {gpuPaying ? "Paying…" : "Pay Invoice"}
                  </button>
                </div>
              )}

              {/* FREE PLAN: usage limits + quota meters + upgrade CTA. */}
              {!isPro(plan) && (
                <div className="turaen-usage-block turaen-sidebar-card w-full rounded-xl p-3 text-left">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[var(--turaen-ink)]">Free plan</span>
                    <span className="text-[10px] tabular-nums text-[var(--turaen-ink-subtle)]">
                      {plan.localEntitlement ? "Usage ∞" : `${freeQuotaPercentValue}% used`}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--turaen-hairline)]">
                    <span className="block h-full rounded-full bg-[var(--turaen-ink)]" style={{ width: `${freeQuotaPercentValue}%` }} />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[10px] tabular-nums text-[var(--turaen-ink-subtle)]">
                    <span>Monthly quota</span>
                    <span>{plan.localEntitlement ? "unlimited" : `${remainingQuotaUnits} / ${monthlyQuotaLimit} units`}</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10px] tabular-nums text-[var(--turaen-ink-subtle)]">
                    <span title="Quota cost of your current model + thinking depth.">Next request</span>
                    <span>~{activeRequestCost} units</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between border-t border-[var(--turaen-hairline-subtle)] pt-1.5 text-[10px]">
                    <span className="text-[var(--turaen-ink-subtle)]">Cloud models</span>
                    <span className="text-[var(--turaen-ink-muted)]" title="Lightweight / fast cloud models are included; flagship tiers need Pro.">Fast tiers</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10px]">
                    <span className="text-[var(--turaen-ink-subtle)]">Local models</span>
                    <span className="text-[var(--turaen-ink-muted)]">≤ 3B</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => requestUpgrade("Unlock larger models, unlimited quota, and full autonomy.")}
                    className="turaen-action-pill mt-2.5 inline-flex h-[30px] w-full items-center justify-center rounded-full text-[11px] font-semibold transition-opacity"
                  >
                    Upgrade to Pro
                  </button>
                </div>
              )}

              {/* PRO PLAN: Cloud GPU billing card. */}
              {isPro(plan) && (
              <div
                className="turaen-usage-block turaen-sidebar-card w-full rounded-xl p-3 text-left"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[var(--turaen-ink)]">Pro Plan</span>
                  <span className="text-[10px] tabular-nums text-[var(--turaen-ink-subtle)]">
                    {plan.localEntitlement ? "Usage ∞" : `Usage ${gpuUsagePercentValue}%`}
                  </span>
                </div>
                <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--turaen-hairline)]">
                  <span className="block h-full rounded-full bg-[var(--turaen-ink)]" style={{ width: `${gpuUsagePercentValue}%` }} />
                </div>
                <div className="mt-2 flex items-center justify-between text-[10px] tabular-nums text-[var(--turaen-ink-subtle)]">
                  <span>Cloud GPU</span>
                  <span>
                    {plan.localEntitlement
                      ? "unlimited"
                      : gpuUsage.remainingCredits > 0
                      ? `PAYG $${gpuUsage.remainingCredits.toFixed(2)}`
                      : `${Math.max(0, Math.round(gpuUsage.remainingQuota ?? 0))}s left`}
                  </span>
                </div>
                {/* Self-hosted provenance: which model/GPU actually runs the job. */}
                <div className="mt-1.5 flex items-baseline justify-between gap-2 border-t border-[var(--turaen-hairline-subtle)] pt-1.5 text-[10px]">
                  <span className="shrink-0 text-[var(--turaen-ink-subtle)]">Runs on</span>
                  <span className="min-w-0 break-words text-right text-[var(--turaen-ink-muted)]" title={gpuUsage.configured ? [gpuUsage.servedModel, gpuUsage.gpuType].filter(Boolean).join(" · ") : undefined}>
                    {gpuUsage.configured
                      ? gpuUsage.servedModel?.split("/").pop()?.replace(/-Instruct$/i, "") || "Self-hosted GPU"
                      : "not configured"}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[10px]">
                  <span className="text-[var(--turaen-ink-subtle)]">Isolation</span>
                  <span className="text-[var(--turaen-ink-muted)]" title="Your prompts stay on your rented GPU. Nothing is stored or logged.">
                    {GPU_PRIVACY_BADGE}
                  </span>
                </div>
                {gpuUsage.configured && (
                  <button
                    type="button"
                    onClick={() => void scaleGpuToZero()}
                    disabled={gpuScaling}
                    title="Release the idle self-hosted GPU now. Nothing is billed."
                    className="turaen-sidebar-row mt-2 inline-flex h-[26px] w-full items-center justify-center rounded-full border border-[var(--turaen-sidebar-card-border)] bg-[var(--turaen-surface)] text-[10px] font-medium text-[var(--turaen-ink)] disabled:opacity-50"
                  >
                    {gpuScaling ? "Releasing…" : "Scale to zero now"}
                  </button>
                )}
                {!plan.localEntitlement && gpuUsage.dueInvoice && (
                  <div className="mt-1.5 flex items-center justify-between border-t border-[var(--turaen-hairline-subtle)] pt-1.5 text-[10px] tabular-nums">
                    <span className="text-[var(--turaen-ink-subtle)]">Invoice</span>
                    <span className={gpuUsage.locked ? "font-semibold text-[var(--turaen-danger-ink)]" : "text-[var(--turaen-ink-muted)]"}>
                      ${Number(gpuUsage.dueInvoice.amountUsd).toFixed(2)} · {gpuUsage.dueInvoice.status}
                      {gpuUsage.dueInvoice.dueDate ? ` · due ${new Date(gpuUsage.dueInvoice.dueDate).toLocaleDateString()}` : ""}
                    </span>
                  </div>
                )}
                {!plan.localEntitlement && !gpuUsage.dueInvoice && gpuUsage.draftAmountUsd > 0 && (
                  <div className="mt-1.5 flex items-center justify-between border-t border-[var(--turaen-hairline-subtle)] pt-1.5 text-[10px] tabular-nums">
                    <span className="text-[var(--turaen-ink-subtle)]">Accrued</span>
                    <span className="text-[var(--turaen-ink-muted)]">${Number(gpuUsage.draftAmountUsd).toFixed(2)} · draft</span>
                  </div>
                )}
                {!gpuUsage.locked && gpuUsage.dueInvoice && gpuUsage.dueInvoice.status !== "paid" && (
                  <button
                    type="button"
                    onClick={() => void payGpuInvoice()}
                    disabled={gpuPaying}
                    className="turaen-sidebar-row mt-2 inline-flex h-[26px] w-full items-center justify-center rounded-full border border-[var(--turaen-sidebar-card-border)] bg-[var(--turaen-surface)] text-[10px] font-medium text-[var(--turaen-ink)] disabled:opacity-50"
                  >
                    {gpuPaying ? "Paying…" : "Pay Invoice"}
                  </button>
                )}
                {gpuBillingNotice && (
                  <p role="status" className="mt-2 text-[10px] leading-4 text-[var(--turaen-ink-muted)]">{gpuBillingNotice}</p>
                )}
              </div>
              )}
              <button
                type="button"
                onClick={() => setFeedbackModalOpen(true)}
                className="turaen-sidebar-row flex h-[32px] w-full items-center gap-2 rounded-lg px-3 text-xs font-medium"
              >
                <MessageSquare size={13} strokeWidth={1.5} />
                <span>Give Feedback</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSettingsTab("general")
                  setIsSettingsOpen(true)
                }}
                className="turaen-sidebar-row flex h-[32px] w-full items-center gap-2 rounded-lg px-3 text-xs font-medium"
              >
                <Settings2 size={13} strokeWidth={1.5} />
                <span>Settings</span>
              </button>
            </div>
          </aside>
        )}

        {/* ========================================================= */}
        {/* MAIN VIEW AREA                                            */}
        {/* ========================================================= */}
        <main className={`ideaai-canvas relative flex min-w-0 flex-1 flex-col overflow-hidden ${sidebarOpen ? "rounded-tl-xl" : ""}`}>
          {/* CENTER CONTENT: FRESH WELCOME VIEW OR ACTIVE CONVERSATION */}
          {messages.length === 0 || freshWelcome ? (
            <section className="flex min-h-0 flex-1 flex-col overflow-hidden justify-between">
              <div className="grid min-h-0 flex-1 place-items-center overflow-y-auto px-5 pt-6 text-center sm:pt-10">
                <div className="turaen-welcome flex w-full max-w-2xl flex-col items-center gap-6">
                  {/* Animated Turaen arch mark: larger, prominent, gentle breathing float + sheen. */}
                  <div className="relative grid h-24 w-24 place-items-center">
                    <TuraenLogo className="turaen-arch-mark h-16 w-16 text-[var(--turaen-ink)]" />
                    <span aria-hidden="true" className="turaen-sheen pointer-events-none absolute inset-0 rounded-3xl" />
                  </div>
                  <div className="flex flex-col gap-2">
                    <h1 className="headline-display text-[clamp(1.6rem,3vw,2.1rem)] tracking-tight text-[var(--turaen-ink)]">
                      {isAuthenticated ? `Welcome back${userName ? `, ${userName}` : ""}.` : "Welcome to Turaen."}
                    </h1>
                    <p className="body-md text-[var(--turaen-ink-muted)]">
                      Your autonomous engineering workspace. Point it at a project and let it plan, edit, run, and verify.
                    </p>
                  </div>

                  {/* Quick starter actions. */}
                  <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                    {quickStarters.map((starter) => (
                      <button
                        key={starter.label}
                        type="button"
                        onClick={() => starter.label === "Fix a bug" && isAstraModel(selectedModel) ? handleCustomSubmit(undefined, starter.prompt) : runQuickStarter(starter.prompt)}
                        className="turaen-welcome-card turaen-sidebar-card flex flex-col gap-1 rounded-2xl px-4 py-3.5 text-left transition-colors"
                      >
                        <span className="text-[13px] font-semibold text-[var(--turaen-ink)]">{starter.label}</span>
                        <span className="text-[12px] leading-5 text-[var(--turaen-ink-muted)]">{starter.detail}</span>
                      </button>
                    ))}
                  </div>

                  {/* On-demand recent sessions trigger. */}
                  {recentSessions.length > 0 && (
                    <div className="w-full">
                      <button
                        type="button"
                        onClick={() => setShowRecentSessions((open) => !open)}
                        aria-expanded={showRecentSessions}
                        className="turaen-hover-pill inline-flex items-center gap-2 rounded-full border border-[var(--turaen-hairline-subtle)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--turaen-ink-muted)]"
                      >
                        <History size={13} strokeWidth={1.5} />
                        Recent sessions
                        <svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className={`transition-transform ${showRecentSessions ? "rotate-180" : ""}`} aria-hidden="true"><path d="M5 8l5 5 5-5" /></svg>
                      </button>
                      {showRecentSessions && (
                        <div className="mt-3 space-y-1.5 text-left">
                          {recentSessions.map((session) => (
                            <button
                              key={session.id}
                              type="button"
                              onClick={() => openChat(session)}
                              className="turaen-sidebar-row flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <MessageSquare size={13} className="shrink-0 text-[var(--turaen-ink-subtle)]" strokeWidth={1.5} />
                                <span className="min-w-0 truncate text-[13px] text-[var(--turaen-ink)]">{session.title}</span>
                              </span>
                              <span className="shrink-0 text-[11px] tabular-nums text-[var(--turaen-ink-subtle)]">
                                {formatRelativeTimestamp(session.updatedAt)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div className="mx-auto w-full max-w-3xl shrink-0 px-4 pb-6 sm:px-6">{renderComposer()}</div>
            </section>
          ) : (
            <section className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              {(() => {
                const firstUser = renderedMessages.find((message) => message.role === "user")
                const promptLabel = firstUser?.content?.replace(/\s+/g, " ").trim() || "Working session"
                return <header className="turaen-prompt-header flex shrink-0 items-center gap-3 border-b border-[var(--turaen-hairline-subtle)] bg-[var(--turaen-surface)] px-4 py-3 sm:px-6">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-[var(--turaen-hairline-subtle)] bg-[var(--turaen-surface-muted)] text-[var(--turaen-ink-muted)]"><Sparkles size={12} strokeWidth={1.5} /></span>
                  <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--turaen-ink-muted)]">{promptLabel}</span>
                  {planSteps.length > 0 && <button type="button" onClick={() => { setInspectorTab("plan"); setInspectorOpen(true) }} className="turaen-hover-pill shrink-0 rounded-full border border-[var(--turaen-hairline-subtle)] bg-[var(--turaen-surface-muted)] px-2.5 py-1 text-[10px] font-medium text-[var(--turaen-ink-muted)] transition-colors">{planSteps.length} steps</button>}
                </header>
              })()}
              <div ref={chatViewportRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-8 sm:px-8 sm:py-10">
                {userTurns.length > 0 && <nav aria-label="Conversation turns" className="absolute left-0 top-1/2 z-20 hidden w-3 -translate-y-1/2 flex-col items-center gap-1.5 md:flex">{userTurns.map((turn, turnIndex) => <button key={turn.id} type="button" onClick={() => scrollToTurn(turn.id)} title={turn.content.slice(0, 120)} aria-label={`Jump to turn ${turnIndex + 1}`} className={`group relative h-0.5 rounded-full transition-all ${activeTurnId === turn.id ? "w-3 bg-[var(--turaen-ink)]" : "w-2 bg-[var(--turaen-hairline)] hover:w-3 hover:bg-[var(--turaen-ink-subtle)]"}`}><span className="pointer-events-none absolute left-4 top-1/2 hidden w-52 -translate-y-1/2 rounded-lg border border-[var(--turaen-hairline)] bg-[var(--turaen-surface)] px-2.5 py-2 text-left text-[10px] leading-4 text-[var(--turaen-ink-muted)] shadow-xl group-hover:block">{turn.content.slice(0, 140)}{turn.content.length > 140 ? "…" : ""}</span></button>)}</nav>}
                <div className="mx-auto w-full max-w-3xl space-y-6 pb-6">
                  {renderedMessages.map((message, index) => (
                    <motion.div
                      key={`${message.id || "message"}-${index}`}
                      ref={(node) => { messageRefs.current[message.id] = node }}
                      data-message-id={message.id}
                      data-turn-id={renderedMessages.slice(0, index + 1).reverse().find((item) => item.role === "user")?.id || message.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className={`flex flex-col ${message.role === "user" ? "items-end" : "items-start"}`}
                    >
                      <div
                        className={`ideaai-message-content min-w-0 max-w-[90%] break-words select-text text-sm leading-6 ${
                          message.role === "user"
                            ? "rounded-2xl border border-[var(--turaen-hairline-subtle)] bg-[var(--turaen-surface-muted)] px-4 py-3 text-[var(--turaen-ink)]"
                            : "text-[var(--turaen-ink)]"
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          {message.role === "assistant" && <TuraenLogo className="mt-1 h-4 w-4 shrink-0 text-[var(--turaen-ink)]" />}
                          <div className="min-w-0 flex-1">
                            {message.role === "user" && message.attachments && message.attachments.length > 0 && (
                              <div className="mb-2 flex flex-wrap gap-2">
                                {message.attachments.map((attachment, attachmentIndex) => (
                                  <a
                                    key={`${message.id}-attachment-${attachmentIndex}`}
                                    href={attachment.dataUrl}
                                    target="_blank"
                                    rel="noreferrer noopener"
                                    title={attachment.name || `Attached image ${attachmentIndex + 1}`}
                                    className="group block overflow-hidden rounded-[12px] border border-black/10 transition-shadow hover:shadow-md"
                                  >
                                    <img
                                      src={attachment.dataUrl}
                                      alt={attachment.name || `Attached image ${attachmentIndex + 1}`}
                                      className="h-24 w-24 object-cover"
                                    />
                                  </a>
                                ))}
                              </div>
                            )}
                            <AntigravityMarkdown
                              content={message.content}
                              onApplyToFile={applyCodeToFile}
                              sanitize={message.role === "assistant"}
                              streaming={message.role === "assistant" && index === renderedMessages.length - 1 && (status === "submitted" || status === "streaming")}
                              elapsedSeconds={(status === "submitted" || status === "streaming") && index === renderedMessages.length - 1 ? thinkingSeconds : undefined}
                              meta={message.role === "assistant" ? {
                                model: message.model || (index === renderedMessages.length - 1 && (status === "submitted" || status === "streaming") ? selectedModel : undefined),
                                durationSeconds: message.durationSeconds ?? (index === renderedMessages.length - 1 && (status === "submitted" || status === "streaming") ? thinkingSeconds : undefined),
                                tokensPerSecond: message.tokensPerSecond ?? (index === renderedMessages.length - 1 ? lastTelemetry?.tokPerSecond : undefined),
                              } : undefined}
                            />
                          </div>
                        </div>
                        {message.role === "assistant" && !(turnActive && index === renderedMessages.length - 1) && <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-[var(--turaen-hairline-subtle)] pt-2 text-[var(--turaen-ink-subtle)]">{(message.model || message.durationSeconds !== undefined) && <span className="mr-1 inline-flex items-center gap-1.5 pl-1 text-[10px] text-[var(--turaen-ink-subtle)]">{message.model && <span className="max-w-[160px] truncate">{message.model}</span>}{message.durationSeconds !== undefined && <span className="tabular-nums">· {Math.max(1, Math.round(message.durationSeconds))}s</span>}</span>}
                          <button type="button" onClick={() => void copyResponse(message)} title="Copy full response" aria-label="Copy full response" className="turaen-hover-pill inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] transition-colors hover:text-[var(--turaen-ink)]">{copiedMessageId === message.id ? <Check size={12} /> : <Clipboard size={12} />}<span>{copiedMessageId === message.id ? "Copied" : "Copy"}</span></button>
                          <button type="button" onClick={() => void recordFeedback(message, "like", messages.findIndex((item) => item.id === message.id))} title="Good response" aria-label="Good response" className={`turaen-hover-pill inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] transition-colors hover:text-[var(--turaen-ink)] ${feedbackByMessage[message.id] === "like" ? "text-emerald-600 dark:text-emerald-400" : ""}`}><ThumbsUp size={12} /><span>Good response</span></button>
                          <button type="button" onClick={() => void recordFeedback(message, "unlike", messages.findIndex((item) => item.id === message.id))} title="Bad response" aria-label="Bad response" className={`turaen-hover-pill inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] transition-colors hover:text-[var(--turaen-ink)] ${feedbackByMessage[message.id] === "unlike" ? "text-rose-600 dark:text-rose-400" : ""}`}><ThumbsDown size={12} /><span>Bad response</span></button>
                        </div>}
                      </div>
                      {activity[message.id] && <WorkspaceActivity turn={activity[message.id]} root={workspaceRoot} seconds={thinkingSeconds}/>}
                    </motion.div>
                  ))}
                  {turnActive && !activity[userTurns.at(-1)?.id || ""] && (
                    <div className="flex items-center gap-2 px-1 py-2 text-xs text-[var(--turaen-ink-muted)]" role="status" aria-live="polite" aria-label={activityLabel}>
                      <IdeaAILogo className="h-4 w-4 animate-pulse opacity-50 grayscale" />
                      <span className="rounded-full border border-[var(--turaen-hairline-subtle)] px-2 py-0.5 font-medium">{activeBrand}</span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--turaen-ink-subtle)]" aria-hidden="true" />
                        <span className="truncate">{activityLabel} {Math.max(0, thinkingSeconds)}s</span>
                      </span>
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>
              </div>
              <div className="mx-auto w-full max-w-3xl shrink-0 px-4 pb-6 sm:px-6">{renderComposer()}</div>
            </section>
          )}
        </main>

        {inspectorOpen && (
          <WorkspaceInspector
            tab={inspectorTab}
            onTabChange={setInspectorTab}
            steps={planSteps}
            changes={workspaceChanges}
            onRevert={(change) => void revertWorkspaceChange(change)}
            onAccept={acceptWorkspaceChange}
          />
        )}
        {inspectorOpen && gitPullRequestUrl && (
          <div className="pointer-events-auto absolute bottom-4 right-4 z-20 rounded-xl border border-emerald-500/30 bg-[var(--turaen-surface)] px-3 py-2 text-xs shadow-xl">
            <span className="mr-2 text-[var(--turaen-ink-muted)]">Pull Request ready</span>
            <a href={gitPullRequestUrl} target="_blank" rel="noreferrer" className="font-medium text-emerald-600 dark:text-emerald-400 underline underline-offset-2">Open on GitHub</a>
          </div>
        )}
      </div>

      {/* Edit Project Dialog */}
      {editingProject && (
        <div data-research-lab className="turaen-modal-overlay fixed inset-0 z-[90] grid place-items-center p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="project-edit-title"
            className="turaen-settings-dialog w-full max-w-xl p-6 text-[var(--turaen-ink)]"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[var(--turaen-ink-subtle)]">
                  Workspace project
                </p>
                <h2 id="project-edit-title" className="mt-1 headline-md text-xl font-medium tracking-tight text-[var(--turaen-ink)]">
                  Edit project
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingProject(null)}
                aria-label="Close"
                className="turaen-hover-pill grid h-8 w-8 place-items-center rounded-lg text-[var(--turaen-ink-subtle)] hover:text-[var(--turaen-ink)]"
              >
                ×
              </button>
            </div>
            <label className="mt-5 block text-xs font-medium text-[var(--turaen-ink-muted)]">
              Project name
              <input
                value={draftProjectName}
                onChange={(event) => setDraftProjectName(event.target.value)}
                className="mt-2 w-full h-[40px] rounded-full border border-[var(--turaen-hairline-subtle)] bg-transparent px-4 text-sm text-[var(--turaen-ink)] outline-none focus:border-[var(--turaen-ink)]"
              />
            </label>
            <div className="mt-5 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[var(--turaen-ink-muted)]">Source folders</h3>
              <span className="text-[10px] text-[var(--turaen-ink-subtle)]">{draftProjectFolders.length}</span>
            </div>
            <div className="mt-2 max-h-48 overflow-y-auto rounded-[16px] border border-[var(--turaen-hairline-subtle)] bg-[var(--turaen-surface-muted)]">
              {draftProjectFolders.map((folder) => (
                <div
                  key={folder}
                  className="flex items-center gap-3 border-b border-[var(--turaen-hairline-subtle)] px-4 py-3 last:border-b-0"
                >
                  <span className="min-w-0 flex-1 truncate text-xs text-[var(--turaen-ink-muted)]" title={folder}>
                    {folder.split(/[\\/]/).filter(Boolean).pop() || folder}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDraftProjectFolders((items) => items.filter((item) => item !== folder))}
                    aria-label={`Remove ${folder}`}
                    className="turaen-hover-pill grid h-7 w-7 place-items-center rounded-lg text-[var(--turaen-ink-subtle)] hover:text-[var(--turaen-ink)]"
                  >
                    ×
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={handleFolderSelect}
                className="turaen-hover-pill flex w-full items-center gap-3 px-4 py-3 text-left text-xs text-[var(--turaen-ink-muted)]"
              >
                <span className="text-sm">＋</span>Add source folder
              </button>
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setProjects((items) => items.filter((item) => item.id !== editingProject.id))
                  if (selectedProject === editingProject.name) setSelectedProject(null)
                  setEditingProject(null)
                }}
                className="rounded-full bg-red-500/10 px-4 py-2 text-xs font-medium text-red-600 hover:bg-red-500/20"
              >
                Remove project
              </button>
              <div className="ml-auto flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingProject(null)}
                  className="turaen-hover-pill rounded-full px-4 py-2 text-xs text-[var(--turaen-ink-muted)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveProjectEditor}
                  className="turaen-action-pill h-[36px] px-5 rounded-[40px] text-button-token font-medium"
                >
                  Save
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Approval Dialog */}
      {pendingApproval && (
        <div data-research-lab className="turaen-modal-overlay fixed inset-0 z-[95] grid place-items-center p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="approval-title"
            className="turaen-settings-dialog w-full max-w-md p-5 text-[var(--turaen-ink)]"
          >
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--turaen-ink-subtle)]">
              Agent approval
            </p>
            <h2 id="approval-title" className="mt-2 text-lg font-semibold tracking-tight text-[var(--turaen-ink)]">
              {pendingApproval.title}
            </h2>
            <pre className="mt-4 max-h-48 overflow-auto rounded-[14px] border border-[var(--turaen-hairline-subtle)] bg-[var(--turaen-surface-muted)] p-3 text-xs leading-5 text-[var(--turaen-ink-muted)] font-mono">
              {pendingApproval.detail}
            </pre>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => resolveApproval(false)}
                className="turaen-hover-pill h-[36px] px-4 rounded-full text-xs text-[var(--turaen-ink-muted)]"
              >
                Decline
              </button>
              <button
                type="button"
                onClick={() => resolveApproval(true)}
                className="turaen-action-pill h-[36px] px-5 rounded-[40px] text-button-token font-medium"
              >
                Approve
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Get Started / auth gate — shown for guests when they attempt a gated action. */}
      <AnimatePresence>
        {showAuthGate && (
          <motion.div
            key="auth-gate"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="turaen-modal-overlay absolute inset-0 z-[120] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Get started with Turaen"
          >
            <div className="h-full max-h-[92%] w-full max-w-lg overflow-hidden rounded-3xl">
              <GetStartedGate
                onAuthenticated={handleGateAuthenticated}
                onContinueAsGuest={continueAsGuest}
                onViewPlans={() => { setSettingsTab("provider-account"); setIsSettingsOpen(true) }}
                reason={authGateReason}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modals */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        initialTab={settingsTab}
        userEmail={userEmail}
        onUseModel={selectLocalModel}
        modelChoices={providerModelOptions}
        plan={plan}
        onPlanChange={updatePlan}
        isAuthenticated={isAuthenticated}
        onLogout={handleLogout}
      />

      <SkillsModal
        isOpen={skillsModalOpen}
        onClose={() => setSkillsModalOpen(false)}
      />

      <FeedbackModal
        isOpen={feedbackModalOpen}
        onClose={() => setFeedbackModalOpen(false)}
      />

      <NightShiftPanel
        isOpen={nightShiftOpen}
        onClose={() => setNightShiftOpen(false)}
        currentWorkspaceRoot={workspaceRoot}
        onSelectWorkspace={handleFolderSelect}
        onOpenModelHub={() => {
          setNightShiftOpen(false)
          setSettingsTab("provider-local")
          setIsSettingsOpen(true)
        }}
        plan={plan}
        onUpgrade={requestUpgrade}
      />

      <CommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onOpenNightShift={() => setNightShiftOpen(true)}
        onOpenSettings={() => { setSettingsTab("general"); setIsSettingsOpen(true) }}
        onOpenBilling={() => { setSettingsTab("provider-account"); setIsSettingsOpen(true) }}
        onRunGit={() => { setInspectorTab("changes"); setInspectorOpen(true) }}
        onFocusComposer={() => textareaRef.current?.focus()}
        onSwitchModel={() => { setSettingsTab("provider-local"); setIsSettingsOpen(true) }}
        onRunCommand={(command) => { if (requiresProForSlashCommand(command, plan)) { requestUpgrade(`${command} is included with Turaen Pro.`); return } setLocalInput(`${command} `); textareaRef.current?.focus() }}
      />
      <UpgradeModal isOpen={Boolean(upgradeReason)} reason={upgradeReason || undefined} plan={plan} onClose={() => setUpgradeReason(null)} />
      {upgradeSuccess && <div className="fixed inset-0 z-50 grid place-items-center bg-emerald-600/95 p-6 text-white"><div className="flex max-w-md flex-col items-center text-center"><motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 16 }} className="grid h-24 w-24 place-items-center rounded-full border-4 border-white/80 bg-white text-emerald-600 shadow-2xl"><CheckCircle2 className="h-14 w-14" strokeWidth={2.5} /></motion.div><h2 className="mt-7 text-3xl font-semibold tracking-tight">Turaen Pro is active</h2><p className="mt-3 text-sm text-white/85">Your workspace has been upgraded. Full local models, cloud providers, and Night Shift automation are now available.</p><button type="button" onClick={() => setUpgradeSuccess(false)} className="mt-8 rounded-full bg-white px-6 py-3 text-sm font-medium text-emerald-700 transition hover:bg-emerald-50">Continue to workspace</button></div></div>}
      </div>
    </div>
  )
}
