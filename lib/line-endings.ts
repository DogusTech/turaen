/**
 * CRLF/LF-tolerant single search-replace.
 *
 * Models emit `\n` line endings; Windows files on disk use `\r\n`. A byte-exact
 * `includes`/`replace` then fails even though the text matches. This normalizes
 * both sides to `\n` for matching and returns the patched string preserving the
 * file's original line endings. Returns `null` when there is no match.
 *
 * Pure and dependency-free so it can run in the renderer, the Electron main
 * process tests, and Node scripts alike.
 */
export function replaceAcrossLineEndings(haystack: string, search: string, replace: string): string | null {
  if (haystack.includes(search)) return haystack.replace(search, replace)
  const normalizedHaystack = haystack.replace(/\r\n/g, "\n")
  const normalizedSearch = search.replace(/\r\n/g, "\n")
  if (!normalizedHaystack.includes(normalizedSearch)) return null
  // Match on the LF-normalized haystack, then restore the file's original line
  // endings so a CRLF file is not silently converted to LF by the edit.
  const usesCrlf = /\r\n/.test(haystack)
  const normalizedReplace = replace.replace(/\r\n/g, "\n")
  const patched = normalizedHaystack.replace(normalizedSearch, normalizedReplace)
  return usesCrlf ? patched.replace(/\n/g, "\r\n") : patched
}

/** True when `haystack` contains `search`, tolerating CRLF/LF differences. */
export function includesAcrossLineEndings(haystack: string, search: string): boolean {
  if (haystack.includes(search)) return true
  return haystack.replace(/\r\n/g, "\n").includes(search.replace(/\r\n/g, "\n"))
}
