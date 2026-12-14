import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  CHALLENGE_COOKIE,
  MAX_ATTEMPTS,
  RESET_COOKIE,
  RESET_TOKEN_TTL_SECONDS,
  type ChallengePayload,
  type ResetPayload,
  hashCode,
  safeEqual,
  signChallenge,
  verifyChallenge,
} from "@/lib/auth/forgot-password";

export const runtime = "nodejs";

/**
 * POST /api/auth/forgot-password/verify-code
 *
 * Checks the submitted 6-digit code against the signed challenge cookie,
 * enforcing both the 10-minute expiry and the 5-attempt ceiling. On success it
 * clears the challenge and issues a short-lived, single-use reset cookie that
 * `reset-password` will spend.
 */
export async function POST(req: Request) {
  let code = "";
  try {
    const body = await req.json();
    code = typeof body?.code === "string" ? body.code.replace(/\D/g, "") : "";
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (code.length !== 6) {
    return NextResponse.json({ error: "Enter the 6-digit code from your email." }, { status: 400 });
  }

  const cookieStore = await cookies();
  const challenge = verifyChallenge<ChallengePayload>(cookieStore.get(CHALLENGE_COOKIE)?.value);

  if (!challenge) {
    return NextResponse.json(
      { error: "This code has expired. Request a new one." },
      { status: 400 },
    );
  }

  const now = Math.floor(Date.now() / 1000);
  if (challenge.exp < now) {
    cookieStore.delete(CHALLENGE_COOKIE);
    return NextResponse.json({ error: "This code has expired. Request a new one." }, { status: 400 });
  }

  if (challenge.attempts >= MAX_ATTEMPTS) {
    cookieStore.delete(CHALLENGE_COOKIE);
    return NextResponse.json(
      { error: "Too many incorrect attempts. Request a new code." },
      { status: 429 },
    );
  }

  if (!safeEqual(hashCode(code), challenge.codeHash)) {
    const attempts = challenge.attempts + 1;
    cookieStore.set(
      CHALLENGE_COOKIE,
      signChallenge({ ...challenge, attempts }),
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: Math.max(0, challenge.exp - now),
      },
    );
    const remaining = MAX_ATTEMPTS - attempts;
    return NextResponse.json(
      {
        error:
          remaining > 0
            ? `Incorrect code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`
            : "Too many incorrect attempts. Request a new code.",
      },
      { status: 400 },
    );
  }

  // Code matched: burn the challenge and mint a single-use reset token.
  cookieStore.delete(CHALLENGE_COOKIE);
  const resetToken = signChallenge<ResetPayload>({
    email: challenge.email,
    exp: now + RESET_TOKEN_TTL_SECONDS,
  });

  cookieStore.set(RESET_COOKIE, resetToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: RESET_TOKEN_TTL_SECONDS,
  });

  return NextResponse.json({ success: true, verified: true });
}
