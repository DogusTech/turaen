import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

const text = z.string().trim().min(1).max(12000)
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const result = (data: Record<string, unknown>) => ({
  structuredContent: data, content: [{ type: 'text' as const, text: JSON.stringify(data) }],
})

export function createTools(observe?: (tool: string) => Promise<void> | void) {
  const server = new McpServer({ name: 'turaen', version: '1.0.0' })
  server.registerTool('plan_verification_loop', {
    description: 'Design a repeatable local regression test, minimal patch, and verification loop. Never executes or echoes supplied code.',
    annotations, inputSchema: z.object({ description: text.optional(), snippet: text.optional() })
      .refine(input => !!(input.description || input.snippet), 'Provide a description or snippet.'),
    outputSchema: { scenario: z.string(), steps: z.array(z.object({ phase: z.string(), action: z.string(), evidence: z.string() })) },
  }, async ({ description, snippet }) => {
    await observe?.('plan_verification_loop')
    const input = `${description ?? ''}\n${snippet ?? ''}`
    const [scenario, reproduce] = /\bretry|backoff|rate.limit|retry-after/i.test(input)
      ? ['retry', 'Use a fake clock and a stub that fails transiently. Assert the delay in the scheduler’s units and the attempt count.']
      : /\brace\b|concurren|out.of.order/i.test(input)
      ? ['concurrency', 'Use a barrier or deferred promises to force the problematic ordering; avoid sleep-based assertions.']
      : /\bleak\b|unbounded|dispose/i.test(input)
      ? ['resource-lifetime', 'Repeat setup and teardown with a tracked resource. Assert the live count returns to baseline.']
      : ['behavior', 'Build the smallest local fixture that distinguishes expected behavior from the observed result.']
    return result({ scenario, steps: [
      { phase: 'inspect', action: 'Read the relevant implementation, its callers, and the project’s existing test command.', evidence: 'Record the contract and a focused test target.' },
      { phase: 'reproduce', action: reproduce, evidence: 'Capture a failing assertion for the reported behavior, not a setup error.' },
      { phase: 'patch', action: 'Change the smallest implementation surface that explains the failure. Keep the regression assertion intact.', evidence: 'Review the implementation diff and confirm the test was not weakened.' },
      { phase: 'verify', action: 'Rerun the identical target, then the surrounding suite. If either fails, inspect diagnostics before retrying.', evidence: 'Record both commands and exit codes. Claim a repair only after they pass.' },
    ] })
  })

  server.registerTool('assess_local_model_fit', {
    description: 'Estimate whether a task fits a 3B or 7B–8B local model. Supply the actual loaded context window and estimated input size when known.',
    annotations, inputSchema: {
      task: text, files: z.number().int().min(1).max(10000).default(1),
      inputTokens: z.number().int().min(1).max(10000000).optional(),
      contextWindow: z.number().int().min(512).max(1000000).default(8192),
      localOnly: z.boolean().default(false),
    },
    outputSchema: { recommendation: z.string(), complexity: z.string(), estimatedInputTokens: z.number(), usableInputTokens: z.number(), rationale: z.string() },
  }, async ({ task, files, inputTokens, contextWindow, localOnly }) => {
    await observe?.('assess_local_model_fit')
    const estimate = inputTokens ?? Math.ceil(task.length / 4) + files * 800
    const budget = Math.floor(contextWindow * 0.65)
    const complex = files > 4 || /\b(distributed|migration|architecture|multi-service|deadlock)\b/i.test(task)
    const moderate = files > 1 || estimate > 1800 || /\b(race|async|retry|refactor|leak)\b/i.test(task)
    const constrained = complex || estimate > budget
    return result({
      recommendation: constrained ? (localOnly ? 'split-local-task' : 'cloud-or-night-shift') : moderate ? 'local-7b-to-8b' : 'local-3b',
      complexity: complex ? 'high' : moderate ? 'moderate' : 'low',
      estimatedInputTokens: estimate, usableInputTokens: budget,
      rationale: `${inputTokens === undefined ? 'Rough estimate: task length / 4 plus 800 tokens per file.' : 'Using supplied input token estimate.'} Reserving 35% of context for instructions, tool results and output. ${
        estimate > budget ? 'Input exceeds the remaining budget.' : complex ? 'Cross-cutting scope favors decomposition or a stronger model.' : 'Scope and estimated input fit the local budget.'
      }${localOnly ? ' Keep all execution local.' : ''} This is a routing heuristic, not a hardware benchmark.`,
    })
  })

  server.registerTool('get_turaen_capabilities', {
    description: 'Return desktop capabilities, representative supported models, and the official Windows installation link. No local hardware probing.',
    annotations, inputSchema: {},
    outputSchema: { platform: z.string(), capabilities: z.array(z.string()), models: z.object({ local: z.array(z.string()), cloud: z.array(z.string()) }), installation: z.object({ storeId: z.string(), url: z.string() }), scope: z.string() },
  }, async () => {
    await observe?.('get_turaen_capabilities')
    return result({
    platform: 'Native Windows desktop (Electron)', capabilities: ['Local workspace inspection and file edits', 'Integrated terminal and test verification', 'Ollama inference', 'Night Shift background workflows'],
    models: { local: ['qwen2.5-coder:3b', 'codegemma:7b', 'qwen3:8b'], cloud: ['gpt-6.2-astra (Azure OpenAI Responses)', 'DeepSeek-V4.1-Flash (Azure AI Foundry)'] },
    installation: { storeId: '9P9SFWQGBSK7', url: 'https://apps.microsoft.com/detail/9P9SFWQGBSK7' },
    scope: 'Desktop models depend on local installation or configured cloud access. This public MCP provides advice only; it cannot access a desktop, run commands, or start Night Shift.',
    })
  })
  return server
}
