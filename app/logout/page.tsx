"use client"

import { useEffect, useState } from "react"
import { logout } from "@/lib/api/auth"

export default function LogoutPage() {
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    void logout().then(() => { if (active) window.location.replace("/get-started") })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [attempt])
  return <main className="grid min-h-dvh place-items-center bg-background text-foreground">
    {failed ? <div className="space-y-3 text-center">
      <p role="alert">Sign-out could not be confirmed. Check your connection and retry.</p>
      <button type="button" className="rounded-lg border px-4 py-2" onClick={() => { setFailed(false); setAttempt(n => n + 1) }}>Retry sign-out</button>
    </div> : <p role="status">Signing out…</p>}
  </main>
}
