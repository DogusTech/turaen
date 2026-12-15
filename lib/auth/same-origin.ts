import { isLocalhostHostname } from "@/lib/plan-entitlements"

export function matchesRequestOrigin(request: Request) {
  const origin = request.headers.get("origin")
  const target = new URL(request.url)
  if (origin === target.origin) return true
  if (!origin || !isLocalhostHostname(target.hostname)) return false
  try {
    const browser = new URL(origin)
    return browser.origin === origin && browser.protocol === target.protocol && browser.port === target.port &&
      isLocalhostHostname(browser.hostname) && browser.host === request.headers.get("host")
  } catch { return false }
}
