/** Count inserted/deleted lines, not unique strings or the size of a replacement block. */
export function lineCounts(before: string | null, after: string) {
  const lines = (s: string) => s.replace(/\r\n/g, "\n").match(/[^\n]*\n|[^\n]+$/g) || []
  const a = lines(before || ""), b = lines(after)
  let start = 0, endA = a.length, endB = b.length
  while (start < endA && start < endB && a[start] === b[start]) start++
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  // Bit-parallel longest common subsequence; repeated lines retain their multiplicity.
  let common = BigInt(0)
  if (endA > start && endB > start) {
    const positions = new Map<string, number[]>(), frequent = new Map<string, bigint>()
    for (let j = start; j < endB; j++) {
      const list = positions.get(b[j])
      if (list) list.push(j - start)
      else positions.set(b[j], [j - start])
    }
    for (let i = start; i < endA; i++) {
      const matches = positions.get(a[i])
      if (!matches) continue
      let mask = frequent.get(a[i])
      if (mask === undefined) {
        mask = matches.reduce((bits, j) => bits | (BigInt(1) << BigInt(j)), BigInt(0))
        if (matches.length > 1 && frequent.size < 128) frequent.set(a[i], mask)
      }
      const x = common | mask
      common = x & ~(x - ((common << BigInt(1)) | BigInt(1)))
    }
  }
  const retained = common.toString(2).replace(/0/g, "").length
  return { additions: endB - start - retained, deletions: endA - start - retained }
}
