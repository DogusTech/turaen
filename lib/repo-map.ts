/**
 * Compact, deterministic repository map injected at session start.
 *
 * Produces a directory tree (depth-limited) plus a lightweight index of
 * key exported symbols per file, so the model has repo-wide context without
 * bloating the context window. Designed for compact 8B models: small,
 * structured, token-cheap.
 */

export interface RepoSymbol {
  file: string
  kind: "export" | "function" | "class" | "interface" | "type" | "const"
  name: string
  line: number
}

export interface RepoMap {
  tree: string
  symbols: RepoSymbol[]
  entryPoints: string[]
  tokenEstimate: number
}

const MAX_TREE_DEPTH = 3
const MAX_SYMBOLS = 60
const MAX_FILES_IN_TREE = 120

/** Estimate tokens conservatively (chars / 2.5). */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 2.5)
}

/** Extract top-level exported symbols from a source file. */
function extractSymbols(filePath: string, content: string): RepoSymbol[] {
  const symbols: RepoSymbol[] = []
  const lines = content.split(/\r?\n/)
  const exportRe = /^\s*(?:export\s+)?(?:async\s+)?(?:function\s+(\w+)|class\s+(\w+)|interface\s+(\w+)|type\s+(\w+)\s*=|const\s+(\w+)\s*=)/
  lines.forEach((line, index) => {
    if (symbols.length >= MAX_SYMBOLS) return
    const m = exportRe.exec(line)
    if (!m) return
    let kind: RepoSymbol["kind"] = "export"
    let name = ""
    if (m[1]) { kind = "function"; name = m[1] }
    else if (m[2]) { kind = "class"; name = m[2] }
    else if (m[3]) { kind = "interface"; name = m[3] }
    else if (m[4]) { kind = "type"; name = m[4] }
    else if (m[5]) { kind = "const"; name = m[5] }
    if (name) symbols.push({ file: filePath, kind, name, line: index + 1 })
  })
  return symbols
}

/** Build a compact directory tree string (depth-limited). */
function buildTree(entries: { path: string; isDirectory: boolean }[]): string {
  const dirs = new Map<string, string[]>()
  const files: string[] = []

  entries.forEach((e) => {
    const parts = e.path.split(/[\\/]/)
    const name = parts[parts.length - 1]
    if (e.isDirectory) {
      const parent = parts.slice(0, -1).join("/")
      const children = dirs.get(parent) || []
      if (!children.includes(name)) children.push(name)
      dirs.set(parent, children)
    } else {
      files.push(e.path)
    }
  })

  const lines: string[] = []
  const visited = new Set<string>()

  function emit(dir: string, prefix: string, depth: number) {
    if (depth > MAX_TREE_DEPTH || visited.has(dir)) return
    visited.add(dir)
    const children = (dirs.get(dir) || []).sort()
    children.forEach((child, i) => {
      const last = i === children.length - 1
      const connector = last ? "└── " : "├── "
      lines.push(`${prefix}${connector}[DIR] ${child}`)
      emit(`${dir}/${child}`, `${prefix}${last ? "    " : "│   "}`, depth + 1)
    })
  }

  emit("", "", 0)

  files.slice(0, MAX_FILES_IN_TREE).sort().forEach((f, i) => {
    const last = i === Math.min(files.length, MAX_FILES_IN_TREE) - 1
    lines.push(`${last ? "└── " : "├── "}[FILE] ${f}`)
  })

  return lines.join("\n")
}

/**
 * Builds a repository map from workspace entries and file contents.
 * `contents` maps file path -> file text for symbol extraction.
 */
export function buildRepoMap(
  entries: { path: string; isDirectory: boolean }[],
  contents: Record<string, string>,
  entryPointHints: string[] = [],
): RepoMap {
  const tree = buildTree(entries)

  const symbols: RepoSymbol[] = []
  Object.entries(contents).forEach(([path, content]) => {
    symbols.push(...extractSymbols(path, content))
  })
  symbols.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
  const truncatedSymbols = symbols.slice(0, MAX_SYMBOLS)

  const entryPoints = entryPointHints.filter((p) => entries.some((e) => e.path === p))

  const symbolSection = truncatedSymbols
    .map((s) => `${s.file}:${s.line} ${s.kind} ${s.name}`)
    .join("\n")

  const mapText = `### Repository Map\n\n${tree}\n\n### Key Symbols\n${symbolSection}\n`
  return {
    tree,
    symbols: truncatedSymbols,
    entryPoints,
    tokenEstimate: estimateTokens(mapText),
  }
}

/** Renders the repo map as a compact system-prompt section. */
export function renderRepoMapSection(repoMap: RepoMap): string {
  const symbolLines = repoMap.symbols.map((s) => `- \`${s.file}:${s.line}\` ${s.kind} ${s.name}`).join("\n")
  const entryPoints = repoMap.entryPoints.length
    ? `\nEntry points: ${repoMap.entryPoints.join(", ")}`
    : ""
  return `### Repository Map (compact)\n\`\`\`\n${repoMap.tree}\n\`\`\`\n\n### Key Symbols${entryPoints}\n${symbolLines}\n`
}
