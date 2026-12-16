import * as fs from "node:fs/promises"
import * as path from "node:path"
import { lineCounts } from "./line-counts"
export { allowsLocalCommand } from "./local-command-policy"

const MAX_BYTES = 512 * 1024
const ignored = /^(?:\.|node_modules$|dist$|out$|release$|coverage$|build$)|(?:\.lock|\.min\.[cm]?js|\.pem|\.key|\.tsbuildinfo)$/i
const textFile = /\.(?:[cm]?[jt]sx?|py|go|rs|java|c|cpp|h|cs|css|html|md|json|ya?ml|toml|sh|txt)$/i
const slash = (s: string) => s.replace(/\\/g, "/")
const lines = (s: string) => s.split(/\r?\n/)
const needed = (ok: unknown, why: string) => { if (!ok) throw new Error(why) }
type SymbolSpan = { name: string; start: number; end: number }

function outline(file: string, source: string): SymbolSpan[] {
  if (!/\.[cm]?[jt]sx?$/i.test(file)) return []
  try {
    const { parse } = require("next/dist/compiled/babel/parser")
    const ast = parse(source, { sourceType: "unambiguous", plugins: [
      ...(/\.[cm]?tsx?$/i.test(file) ? ["typescript"] : []), ...(!/\.([cm]?ts)$/i.test(file) ? ["jsx"] : []),
    ] })
    const out: SymbolSpan[] = []
    const visit = (node: any) => {
      if (!node || out.length >= 100) return
      const name = node.id?.name ?? node.key?.name
      if (name && /(?:Declaration|Declarator|Method)$/.test(node.type)) {
        out.push({ name, start: node.loc.start.line - 1, end: node.loc.end.line })
      }
      for (const child of Object.values(node)) {
        if (Array.isArray(child)) child.forEach(x => x?.type && visit(x))
        else if ((child as any)?.type) visit(child)
      }
    }
    visit(ast.program)
    return out
  } catch { return [] }
}

// Treat horizontal spacing as equivalent outside literals only. Multiline
// literals cannot be identified safely line-by-line; keep exact interior
// spacing on lines containing a quote.
function matchKey(line: string) {
  const trimmed = line.trim()
  return /["'`]/.test(trimmed) ? trimmed : trimmed.replace(/[ \t]+/g, " ")
}
function blockMatches(source: string[], search: string) {
  const wanted = lines(search).map(matchKey)
  needed(search.trim() && wanted.length <= 60, "SEARCH must contain 1–60 nonempty-context lines.")
  const matches: number[] = []
  for (let i = 0; i <= source.length - wanted.length; i++) {
    if (wanted.every((s, j) => matchKey(source[i + j]) === s)) matches.push(i)
    if (matches.length === 2) break
  }
  return matches
}

export type LocalAction = {
  tool: string; path?: string; query?: string; symbol?: string; anchor?: string
  range?: [number, number]
  readOnly?: boolean
  search?: string; replace?: string; content?: string; command?: string
}
export type LocalChange = { path: string; before: string | null; after: string; additions: number; deletions: number }
export type LocalToolResult = { success: boolean; denied?: boolean; content?: string; error?: string; readHint?: string; cached?: boolean; change?: LocalChange; testCommand?: string; exitCode?: number; count?: number; files?: string[]; range?: [number, number] }

type Slice = { file: string; source: string; start: number; end: number; failures: number }

export class LocalWorkspace {
  private files: string[] = []
  private slice?: Slice
  private reads = new Map<string, { slice: Slice; result: LocalToolResult }>()
  constructor(private readonly root: string) {}

  invalidateReads(file?: string) {
    for (const [key, read] of this.reads) {
      if (!file || read.slice.file === file) this.reads.delete(key)
    }
    if (!file || this.slice?.file === file) this.slice = undefined
  }

  private async target(file: string) {
    const parts = slash(file).split("/")
    needed(parts.length && parts.every(p => p && !ignored.test(p) && !/[<>:"|?*\x00-\x1f]/.test(p) &&
      !/[ .]$/.test(p) && !/^(con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p)), "Use a visible relative workspace path.")
    const root = await fs.realpath(this.root)
    let dest = root
    for (const part of parts) {
      dest = path.join(dest, part)
      try { needed(!(await fs.lstat(dest)).isSymbolicLink(), "Symlinks are not workspace targets.") }
      catch (err: any) { if (err.code !== "ENOENT") throw err }
    }
    return dest
  }
  private async read(file: string) {
    const dest = await this.target(file)
    const stat = await fs.stat(dest)
    needed(stat.isFile() && stat.nlink === 1 && stat.size <= MAX_BYTES, "Not a bounded, unlinked text file.")
    const source = await fs.readFile(dest, "utf8")
    needed(!/[\0\ufffd]/.test(source), "Not UTF-8 text.")
    return source
  }
  async checkTestPath(command: string) {
    if (command.startsWith("node --test ")) await this.read(command.slice("node --test ".length))
  }
  async explore(task: string): Promise<LocalToolResult> {
    const walk = async (dir: string, rel: string, depth: number) => {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        if (this.files.length >= 1500) break
        if (ignored.test(entry.name) || entry.isSymbolicLink()) continue
        const file = rel ? `${rel}/${entry.name}` : entry.name
        if (entry.isFile() && textFile.test(file)) this.files.push(file)
        else if (entry.isDirectory() && depth < 6) await walk(path.join(dir, entry.name), file, depth + 1)
      }
    }
    await walk(await fs.realpath(this.root), "", 0)
    const words = task.toLowerCase().match(/[a-z0-9_-]{3,}/g) || []
    const score = (f: string) => words.reduce((n, w) => n + Number(f.toLowerCase().includes(w)), 0)
    this.files.sort((a,b) => score(b) - score(a) || a.length - b.length || a.localeCompare(b))
    const summary: string[] = []
    for (const [i, file] of this.files.slice(0, 80).entries()) {
      let names: string[] = []
      if (i < 16 && /\.[cm]?[jt]sx?$/i.test(file)) {
        try { names = outline(file, await this.read(file)).slice(0, 12).map(s => s.name) } catch { /* path only */ }
      }
      summary.push(names.length ? `${file}: ${names.join(", ")}` : file)
    }
    let testCommand: string | undefined
    if (this.files.includes("package.json")) {
      try { if (JSON.parse(await this.read("package.json")).scripts?.test) testCommand = "npm test" } catch { /* no known test */ }
    }
    return { success: true, content: summary.join("\n").slice(0, 4500), testCommand, count: this.files.length }
  }
  async execute(a: LocalAction): Promise<LocalToolResult> {
    if (a.tool === "search_code") {
      const q = a.query
      needed(typeof q === "string" && q.trim() && q.length <= 200, "Provide a short literal query.")
      const hits: string[] = []
      const files: string[] = []
      for (const file of this.files.slice(0, 300)) {
        try {
          const line = lines(await this.read(file)).find(s => s.includes(q!))
          if (line !== undefined) { files.push(file); hits.push(`${file}: ${line.trim().slice(0, 200)}`) }
          else if (file.toLowerCase().includes(q!.toLowerCase())) { files.push(file); hits.push(file) }
        } catch { /* skip unreadable files */ }
        if (hits.length === 8) break
      }
      return { success: true, content: hits.join("\n") || "No hits in bounded search.", count: hits.length, files }
    }
    const file = slash(a.path || "")
    const readKey = (symbol?: string, anchor?: string, range?: [number, number]) =>
      JSON.stringify([file, symbol || "", anchor || "", range])
    if (a.tool === "read_file") {
      if (a.range !== undefined) {
        needed(Array.isArray(a.range) && a.range.length === 2 && a.range.every(Number.isSafeInteger) &&
          a.range[0] >= 1 && a.range[1] >= a.range[0] && !a.symbol && !a.anchor, "Use a 1-based inclusive range without a symbol or anchor.")
      }
      const cached = this.reads.get(readKey(a.symbol, a.anchor, a.range))
      if (cached) {
        this.slice = cached.slice
        return { ...cached.result, cached: true }
      }
    }
    const dest = await this.target(file)
    if (a.tool === "write_file" && this.slice?.file !== file) {
      needed(typeof a.content === "string" && a.content.length <= 16000, "Provide bounded content.")
      await fs.mkdir(path.dirname(dest), { recursive: true })
      await fs.writeFile(dest, a.content!, { flag: "wx" })
      this.invalidateReads(file)
      this.files.unshift(file)
      return { success: true, content: `Created ${file}`, change: { path: file, before: null, after: a.content!, ...lineCounts(null, a.content!) } }
    }
    const source = await this.read(file)
    const all = lines(source)
    if (a.tool === "read_file") {
      const span = a.symbol ? outline(file, source).find(s => s.name === a.symbol) : undefined
      let hit = a.anchor ? all.findIndex(s => s.includes(a.anchor!)) : -1
      const missed = Boolean((a.symbol && !span) || (a.anchor && hit < 0))
      let readHint: string | undefined
      if (missed) {
        if (hit < 0 && !span) {
          const tokens = (a.symbol || a.anchor || "").match(/[A-Za-z_$][\w$]*/g) || []
          const names = new Set(tokens.filter(token => !/^(?:async|await|class|const|def|export|function|let|return|var)$/.test(token)))
          hit = all.findIndex(line => line.match(/[A-Za-z_$][\w$]*/g)?.some(name => names.has(name)))
        }
        readHint = `Selector unresolved; showing ${span || hit >= 0 ? "possible matching context" : "the opening lines"}, not a confirmed match. Use an exact anchor from this excerpt before editing.`
      }
      const start = a.range ? a.range[0] - 1 : span?.start ?? Math.max(0, hit - 3)
      needed(start < all.length, `Range starts beyond the end of this ${all.length}-line file.`)
      let end = Math.min(all.length, start + 60, a.range?.[1] ?? span?.end ?? start + 24)
      while (end > start && all.slice(start, end).join("\n").length > 5000) end--
      needed(end > start, "Slice exceeds text budget.")
      const old = this.slice
      this.slice = missed ? undefined : { file, source, start, end, failures: old?.file === file && old.source === source && old.start === start && old.end === end ? old.failures : 0 }
      const result: LocalToolResult = { success: true, content: all.slice(start, end).join("\n"), range: [start + 1, end], readHint }
      if (this.slice) {
        const cached = { slice: this.slice, result }
        this.reads.set(readKey(a.symbol, a.anchor, a.range), cached)
        this.reads.set(readKey(undefined, undefined, result.range), cached)
      }
      return result
    }
    const s = this.slice
    if (s && s.file === file && s.source !== source) this.invalidateReads(file)
    if (!s || file !== s.file || s.source !== source) throw new Error("Read a fresh slice of this file before editing.")
    needed((await fs.stat(dest)).nlink === 1, "Refusing to edit a hard-linked file.")
    let at = s.start, count = s.end - s.start, replacement: string
    if (a.tool === "edit_block") {
      needed(typeof a.search === "string" && typeof a.replace === "string", "Supply SEARCH and REPLACE as strings.")
      const hits = blockMatches(all, a.search!)
      count = lines(a.search!).length
      if (hits.length !== 1 || hits[0] < s.start || hits[0] + count > s.end) {
        s.failures++
        throw new Error(s.failures >= 2 ? "Two failed matches. write_file may now replace ONLY the last read slice; return its complete replacement." : "SEARCH missing, outside slice, or ambiguous. Copy unique surrounding lines from the slice.")
      }
      at = hits[0]
      replacement = a.replace!
      const indent = (x: string) => x.match(/^[\t ]*/)?.[0] || ""
      const from = indent(lines(a.search!)[0]), to = indent(all[at])
      if (from !== to) replacement = lines(replacement).map(l => l && l.startsWith(from) ? to + l.slice(from.length) : l).join("\n")
    } else {
      needed(a.tool === "write_file" && s.failures >= 2 && typeof a.content === "string", "Existing files require edit_block. No scoped fallback available.")
      replacement = a.content!
    }
    needed(replacement.length <= 16000, "Replacement exceeds slice budget.")
    const added = replacement ? lines(replacement) : []
    // Keep untouched mixed line endings byte-for-byte.
    const raw = source.match(/[^\n]*\n|[^\n]+$/g) || []
    const eol = (raw[at]?.match(/\r?\n$/) || source.match(/\r?\n/))?.[0] ?? "\n"
    const tail = raw.slice(at + count).join("")
    const after = raw.slice(0, at).join("") + added.join(eol) + (added.length && raw[at + count - 1]?.endsWith("\n") ? eol : "") + tail
    needed(after !== source, "No change.")
    await fs.writeFile(dest, after, "utf8")
    this.invalidateReads(file)
    return { success: true, content: `Updated ${file}`, change: { path: file, before: source, after, ...lineCounts(source, after) } }
  }
}
