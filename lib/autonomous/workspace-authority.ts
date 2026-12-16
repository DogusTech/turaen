import * as fs from "node:fs/promises"
import * as path from "node:path"

export function workspaceEnvironment(env: Readonly<Record<string, string | undefined>>) {
  return Object.fromEntries(Object.entries(env).filter(([key]) =>
    /^(path|pathext|systemroot|windir|comspec|programfiles(?:\(x86\))?|programw6432|home|userprofile|homedrive|homepath|temp|tmp|tmpdir|localappdata|appdata|lang|lc_all|shell)$/i.test(key)))
}

export async function workspaceTarget(root: string, relative: string, writing = false) {
  const candidate = path.resolve(root, relative)
  const parts = path.relative(root, candidate).split(path.sep).filter(Boolean)
  if (parts[0] === ".." || path.isAbsolute(path.relative(root, candidate))) throw new Error("Path outside selected workspace.")
  if (parts.some(p => /[:\x00-\x1f]/.test(p) || /[ .]$/.test(p) || /^(con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p))) throw new Error("Invalid workspace path.")
  let current = root
  for (const part of parts) {
    current = path.join(current, part)
    try {
      const stat = await fs.lstat(current)
      if (stat.isSymbolicLink() || (stat.isFile() && stat.nlink > 1)) throw new Error("Linked workspace target refused.")
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT" && writing) break
      throw err
    }
  }
  return candidate
}
