/**
 * Turaen desktop auth hand-off.
 *
 * When a user starts a Log In / Sign Up from inside the Electron desktop app we
 * send them to the web auth page in their preferred browser (`?desktop_auth=1`).
 * After the web session is established, the browser returns the signed-in user
 * to the desktop app through the custom `turaen://auth-callback` protocol so the
 * app can complete sign-in without the user re-entering credentials.
 *
 * This module centralizes the protocol/scheme constants and the payload shape
 * shared by the web completion handler and the desktop renderer.
 */

export const TURAEN_PROTOCOL = "turaen"
export const DESKTOP_AUTH_CALLBACK_URL = "turaen://auth-callback"
export const DESKTOP_AUTH_QUERY_PARAM = "desktop_auth"

/** Payload handed from the web page back into the desktop renderer. */
export type DesktopAuthHandoff = {
  /** Firebase ID token (short-lived) the desktop app can use to confirm auth. */
  idToken: string
  email: string | null
  displayName: string | null
  uid: string
}

/** True when the current web page was opened as a desktop auth hand-off. */
export function isDesktopAuthFlow(search: string): boolean {
  if (typeof window === "undefined") return false
  try {
    return new URLSearchParams(search || window.location.search).get(DESKTOP_AUTH_QUERY_PARAM) === "1"
  } catch {
    return false
  }
}

/**
 * Builds the `turaen://auth-callback` deep link. The hand-off payload rides in
 * the query string so the Electron main process can forward it to the renderer
 * via `open-url` (macOS) or `second-instance` (Windows/Linux).
 */
export function buildDesktopAuthCallbackUrl(handoff: DesktopAuthHandoff): string {
  const params = new URLSearchParams()
  if (handoff.idToken) params.set("id_token", handoff.idToken)
  if (handoff.email) params.set("email", handoff.email)
  if (handoff.displayName) params.set("display_name", handoff.displayName)
  if (handoff.uid) params.set("uid", handoff.uid)
  const query = params.toString()
  return query ? `${DESKTOP_AUTH_CALLBACK_URL}?${query}` : DESKTOP_AUTH_CALLBACK_URL
}

/** Parses a `turaen://auth-callback` URL into a typed hand-off payload. */
export function parseDesktopAuthCallback(rawUrl: string): DesktopAuthHandoff | null {
  if (!rawUrl || typeof rawUrl !== "string") return null
  if (!rawUrl.toLowerCase().startsWith(`${TURAEN_PROTOCOL}://`)) return null
  let params: URLSearchParams
  try {
    // `new URL` parses custom schemes as opaque; strip the prefix and read the
    // query string manually so the payload is never lost.
    const queryIndex = rawUrl.indexOf("?")
    params = new URLSearchParams(queryIndex >= 0 ? rawUrl.slice(queryIndex + 1) : "")
  } catch {
    return null
  }
  return {
    idToken: params.get("id_token") || "",
    email: params.get("email"),
    displayName: params.get("display_name"),
    uid: params.get("uid") || "",
  }
}
