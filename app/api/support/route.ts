import { NextResponse } from "next/server";
import { escapeHtml } from "@/lib/email/verification-email";
import { getResendClient, resolveFromEmail } from "@/lib/email/mailer";

export const runtime = "nodejs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUPPORT_INBOX = process.env.SUPPORT_INBOX_EMAIL || "support@turaen.com";

/**
 * POST /api/support
 *
 * Delivers a support message to the Turaen support inbox via Resend. The
 * visible sender is the verified `noreply@turaen.com` identity (`reply-to` is
 * the requesting user) so replies thread correctly and the brand never leaks a
 * third-party address.
 *
 * When Resend is not configured the endpoint answers 503 with an actionable
 * message so the UI can fall back to a `mailto:support@turaen.com` link instead
 * of failing silently.
 */
export async function POST(req: Request) {
  let email = "";
  let topic = "";
  let message = "";

  try {
    const body = await req.json();
    email = typeof body?.email === "string" ? body.email.trim() : "";
    topic = typeof body?.topic === "string" ? body.topic.trim().slice(0, 120) : "";
    message = typeof body?.message === "string" ? body.message.trim().slice(0, 5000) : "";
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (message.length < 10) {
    return NextResponse.json({ error: "Please add a little more detail." }, { status: 400 });
  }

  const resend = getResendClient();
  if (!resend) {
    return NextResponse.json(
      {
        error:
          "Support email is not configured on this environment. Please email support@turaen.com directly.",
      },
      { status: 503 },
    );
  }

  const submittedAt = new Date().toUTCString();
  const subject = `[Turaen Support] ${topic || "New request"}`;

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b;line-height:1.6;">
      <h2 style="margin:0 0 12px;">New support request</h2>
      <p style="margin:0 0 6px;"><strong>From:</strong> ${escapeHtml(email)}</p>
      <p style="margin:0 0 6px;"><strong>Topic:</strong> ${escapeHtml(topic || "—")}</p>
      <p style="margin:0 0 6px;"><strong>Received:</strong> ${escapeHtml(submittedAt)}</p>
      <hr style="border:none;border-top:1px solid #e4e4e7;margin:16px 0;">
      <p style="margin:0;white-space:pre-wrap;">${escapeHtml(message)}</p>
    </div>`;

  const text = `New support request\n\nFrom: ${email}\nTopic: ${topic || "—"}\nReceived: ${submittedAt}\n\n${message}`;

  const result = await resend.emails.send({
    from: resolveFromEmail(),
    to: SUPPORT_INBOX,
    replyTo: email,
    subject,
    html,
    text,
  });

  if (result.error) {
    console.error("Support email send failed:", result.error);
    return NextResponse.json(
      { error: "Your message could not be sent right now. Please email support@turaen.com directly." },
      { status: 502 },
    );
  }

  return NextResponse.json({ success: true, message: "Message sent." });
}
