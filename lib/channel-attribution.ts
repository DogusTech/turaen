const keys = ["utm_source", "utm_medium", "utm_campaign"] as const
const storageKey = "turaen:campaign"

export function campaignTags(search: string) {
  const input = new URLSearchParams(search)
  const tags = new URLSearchParams()
  for (const key of keys) {
    const value = input.get(key)
    if (value && /^[a-z0-9][a-z0-9._ -]{0,63}$/i.test(value)) tags.set(key, value)
  }
  return tags
}

export function currentCampaign() {
  const incoming = campaignTags(window.location.search)
  try {
    if (incoming.size) sessionStorage.setItem(storageKey, incoming.toString())
    else return campaignTags(sessionStorage.getItem(storageKey) || "")
  } catch { /* Storage is optional. Current URL tags still work. */ }
  return incoming
}

export function campaignHref(href: string, tags: URLSearchParams) {
  const url = new URL(href, "https://turaen.com")
  if (url.origin !== "https://turaen.com" || !tags.size) return href
  tags.forEach((value, key) => url.searchParams.set(key, value))
  return url.pathname + url.search + url.hash
}
