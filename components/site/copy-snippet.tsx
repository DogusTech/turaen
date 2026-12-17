"use client"

import { useState } from "react"

export function CopySnippet({ text, label }: { text: string; label: string }) {
  const [message, setMessage] = useState("")
  return <div><pre><code>{text}</code></pre><button type="button" onClick={async () => {
    try { await navigator.clipboard.writeText(text); setMessage("Copied.") }
    catch { setMessage("Clipboard unavailable. Select the snippet and copy it manually.") }
  }}>Copy {label}</button>{" "}<span role="status">{message}</span></div>
}
