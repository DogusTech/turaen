/** Instance-local backstop. Only the hosting platform's overwritten IP header
 * identifies callers; other deployments share a bounded anonymous bucket. */
export function requestWindow(limit: number) {
  const counts = new Map<string, number>()
  let resetAt = 0
  return (request: Request) => {
    const now = Date.now()
    if (now >= resetAt) { counts.clear(); resetAt = now + 60_000 }
    const ip = process.env.VERCEL === "1" && request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim()
    const key = ip && ip.length <= 45 ? ip : "anonymous"
    const count = counts.get(key) || 0
    if (count >= limit || (!count && counts.size >= 8192)) return Math.ceil((resetAt - now) / 1000)
    counts.set(key, count + 1)
    return 0
  }
}
