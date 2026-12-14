import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  CODE_TTL_SECONDS,
  CHALLENGE_COOKIE,
  EMAIL_RE,
  generateSixDigitCode,
  hashCode,
  signChallenge,
} from "@/lib/auth/forgot-password";
import { resetCodeEmail } from "@/lib/auth/forgot-password-email";
import { getResendClient, resolveFromEmail } from "@/lib/email/mailer";

export const runtime = "nodejs";

/**
 * POST /api/auth/forgot-password/send-code
 *
 * Validates the email, confirms a Firebase user exists (via Firebase Admin
 * `getUserByEmail`), then emails a cryptographically random 6-digit code and
 * stores only its SHA-256 hash — together with a 10-minute expiry and an
 * attempt counter — inside a signed HttpOnly challenge cookie.
 *
 * To avoid leaking which addresses are registered, the response is identical
 * whether or not the account exists; the code is simply not sent when no user
 * is found.
 */
export async function POST(req: Request) {
  let email = "";
  try {
    const body = await req.json();
    email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }

  // Does a Firebase account exist for this email? Never throw the raw result
  // back to the client; we only branch on it internally.
  let userExists = false;
  try {
    const { getAdminAuth } = await import("@/lib/firebase-admin");
    await getAdminAuth().getUserByEmail(email);
    userExists = true;
  } catch (error: unknown) {
    const code = (error as { code?: string })?.code;
    if (code !== "auth/user-not-found") {
      console.error("Forgot-password user lookup failed:", error);
      return NextResponse.json(
        { error: "Could not reach the authentication service. Please try again shortly." },
        { status: 500 },
      );
    }
  }

  const code = generateSixDigitCode();
  const cookieStore = await cookies();
  const challenge = signChallenge({
    email,
    codeHash: hashCode(code),
    exp: Math.floor(Date.now() / 1000) + CODE_TTL_SECONDS,
    attempts: 0,
  });

  cookieStore.set(CHALLENGE_COOKIE, challenge, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: CODE_TTL_SECONDS,
  });

  // Only send the code when an account actually exists — but always answer the
  // same way so the endpoint can't be used to enumerate registered emails.
  if (userExists) {
    const resend = getResendClient();
    if (resend) {
      const { subject, html, text } = resetCodeEmail(code);
      const result = await resend.emails.send({
        from: resolveFromEmail(),
        to: email,
        subject,
        html,
        text,
      });
      if (result.error) {
        console.error("Resend password-reset send failed:", result.error);
        return NextResponse.json({ error: "Email could not be sent. Please try again." }, { status: 502 });
      }
    } else {
      console.warn(`[forgot-password] RESEND_API_KEY missing — code for ${email} is ${code}`);
    }
  }

  return NextResponse.json({
    success: true,
    message: "If an account exists for this email, a 6-digit code is on its way.",
    expiresInSeconds: CODE_TTL_SECONDS,
  });
}
