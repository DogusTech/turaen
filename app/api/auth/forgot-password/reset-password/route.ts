import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  RESET_COOKIE,
  type ResetPayload,
  verifyChallenge,
} from "@/lib/auth/forgot-password";

export const runtime = "nodejs";

/**
 * POST /api/auth/forgot-password/reset-password
 *
 * Validates the short-lived single-use reset cookie and a new password (min 8
 * characters), then updates the account through Firebase Admin
 * (`updateUser(uid, { password })`). The reset cookie is invalidated on every
 * outcome so a token can never be replayed.
 */
export async function POST(req: Request) {
  let password = "";
  let confirm = "";
  try {
    const body = await req.json();
    password = typeof body?.password === "string" ? body.password : "";
    confirm = typeof body?.confirmPassword === "string" ? body.confirmPassword : password;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const cookieStore = await cookies();
  const reset = verifyChallenge<ResetPayload>(cookieStore.get(RESET_COOKIE)?.value);

  if (!reset) {
    return NextResponse.json(
      { error: "Your reset session has expired. Start again from the login page." },
      { status: 400 },
    );
  }

  const now = Math.floor(Date.now() / 1000);
  if (reset.exp < now) {
    cookieStore.delete(RESET_COOKIE);
    return NextResponse.json(
      { error: "Your reset session has expired. Start again from the login page." },
      { status: 400 },
    );
  }

  if (password.length < 8) {
    return NextResponse.json({ error: "Your password must be at least 8 characters." }, { status: 400 });
  }

  if (password !== confirm) {
    return NextResponse.json({ error: "The two passwords do not match." }, { status: 400 });
  }

  try {
    const { getAdminAuth } = await import("@/lib/firebase-admin");
    const adminAuth = getAdminAuth();
    const user = await adminAuth.getUserByEmail(reset.email);
    await adminAuth.updateUser(user.uid, { password });
  } catch (error: unknown) {
    const code = (error as { code?: string })?.code;
    console.error("Password reset update failed:", error);
    cookieStore.delete(RESET_COOKIE);
    if (code === "auth/user-not-found") {
      return NextResponse.json(
        { error: "We couldn't find that account any more. Please sign up again." },
        { status: 404 },
      );
    }
    if (code === "auth/weak-password") {
      return NextResponse.json({ error: "Choose a stronger password (at least 8 characters)." }, { status: 400 });
    }
    return NextResponse.json(
      { error: "Could not update your password right now. Please try again." },
      { status: 500 },
    );
  }

  // Single-use: invalidate the reset token regardless of the outcome above.
  cookieStore.delete(RESET_COOKIE);

  return NextResponse.json({ success: true, message: "Your password has been updated." });
}
