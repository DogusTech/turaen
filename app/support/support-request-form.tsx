"use client"

import { useState, type FormEvent } from "react"

type Status = "idle" | "sending" | "sent" | "error"

const TOPICS = [
  "Account & Login",
  "Local Ollama Models",
  "Cloud Continuity",
  "General & Billing",
  "Something else",
] as const

/**
 * SupportRequestForm — a compact contact form that posts to `/api/support`.
 * When Resend is configured the request is emailed to the Turaen support inbox;
 * otherwise the API reports an actionable fallback and the user is pointed at
 * `support@turaen.com`.
 */
export function SupportRequestForm() {
  const [status, setStatus] = useState<Status>("idle")
  const [error, setError] = useState("")

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const payload = {
      email: String(data.get("email") || "").trim(),
      topic: String(data.get("topic") || "").trim(),
      message: String(data.get("message") || "").trim(),
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
      setStatus("error")
      setError("Enter a valid email address so we can reply.")
      return
    }
    if (payload.message.length < 10) {
      setStatus("error")
      setError("Please add a little more detail (at least 10 characters).")
      return
    }

    setStatus("sending")
    setError("")
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body?.error || "Your message could not be sent. Please email support@turaen.com.")
      setStatus("sent")
      form.reset()
    } catch (err) {
      setStatus("error")
      setError(err instanceof Error ? err.message : "Something went wrong. Please email support@turaen.com.")
    }
  }

  if (status === "sent") {
    return (
      <div className="tsupport__form tsupport__form--done" role="status">
        <h3 className="tsupport__card-title">Message sent</h3>
        <p className="tsupport__card-body">
          Thanks — we&rsquo;ve received your request and will reply to your email. For anything urgent, write to{" "}
          <a href="mailto:support@turaen.com">support@turaen.com</a>.
        </p>
        <button type="button" className="tsupport__btn tsupport__btn--ghost" onClick={() => setStatus("idle")}>
          Send another message
        </button>
      </div>
    )
  }

  return (
    <form className="tsupport__form" onSubmit={onSubmit} noValidate>
      <div className="tsupport__field">
        <label htmlFor="sup-email">Your email</label>
        <input id="sup-email" name="email" type="email" autoComplete="email" placeholder="you@company.com" required />
      </div>

      <div className="tsupport__field">
        <label htmlFor="sup-topic">Topic</label>
        <select id="sup-topic" name="topic" defaultValue={TOPICS[0]}>
          {TOPICS.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      </div>

      <div className="tsupport__field">
        <label htmlFor="sup-message">How can we help?</label>
        <textarea id="sup-message" name="message" rows={5} placeholder="Describe the issue and include any relevant details…" required />
      </div>

      {status === "error" && <p className="tsupport__error" role="alert">{error}</p>}

      <button type="submit" className="tsupport__btn tsupport__btn--primary" disabled={status === "sending"}>
        {status === "sending" ? <span className="tsupport__spinner" /> : null}
        {status === "sending" ? "Sending…" : "Send message"}
      </button>
    </form>
  )
}
