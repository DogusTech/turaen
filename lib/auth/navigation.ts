export function safeReturnTo(value: unknown): string {
  const fallback = "/mac-test"
  if (typeof value !== "string" || !value.startsWith("/") || value.length > 2048) return fallback
  try {
    // Check encoded separators too: a second router must not reinterpret this as a host.
    const path = value.split(/[?#]/, 1)[0]
    const decoded = decodeURIComponent(path)
    if (/[\\\u0000-\u001f\u007f]/.test(value + decoded) || decoded.startsWith("//")) return fallback
    const url = new URL(value, "https://return.invalid")
    if (url.origin !== "https://return.invalid" || url.pathname.startsWith("//")) return fallback
    if (/^\/(?:signin|signup|login|register|logout|forgot-password|api\/auth)(?:\/|$)/i.test(url.pathname)) return fallback
    return url.pathname + url.search + url.hash
  } catch {
    return fallback
  }
}
