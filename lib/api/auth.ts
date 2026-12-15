import { fetchApi, setCsrfToken } from "./client";

export async function getCsrfToken() {
  const res = await fetchApi("/auth/csrf");
  if (res && res.token) {
    setCsrfToken(res.token);
  }
  return res;
}

export async function createSession(idToken: string) {
  // Call Next.js API Route directly, bypassing proxy
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    credentials: "same-origin",
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ idToken })
  });
  
  let data;
  try {
    data = await res.json();
  } catch (e) {
    throw new Error("Failed to parse login response");
  }

  if (!res.ok) {
    throw new Error(`API Error (${res.status}): ${data.error || "Unknown error"}`);
  }
  
  return data;
}

let pendingLogout: Promise<void> | null = null

export function logout() {
  return pendingLogout ??= performLogout().finally(() => { pendingLogout = null })
}

async function performLogout() {
  const { endAccountSession } = await import("../auth/logout")
  setCsrfToken("")
  await endAccountSession(async () => {
    const response = await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin", signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw new Error("Could not end the cloud session.")
  }, async () => {
    const [{ signOut }, { auth }] = await Promise.all([import("firebase/auth"), import("../firebase")])
    await signOut(auth)
  }, async () => {
    const bridge = (window as Window & { electronAPI?: { invoke(channel: string, state: object): Promise<{ success: boolean }> } }).electronAPI
    if (bridge && !(await bridge.invoke("subscription:set", { tier: "free", devPreview: false })).success) {
      throw new Error("Could not reset the desktop subscription.")
    }
  })
}

export async function getMe() {
  return fetchApi("/auth/me");
}
