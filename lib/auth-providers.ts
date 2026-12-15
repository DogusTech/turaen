"use client"

import {
  GithubAuthProvider,
  GoogleAuthProvider,
  OAuthProvider,
  type AuthProvider,
} from "firebase/auth"

/**
 * Turaen social auth providers.
 *
 * Both Google and GitHub OAuth are first-class. Providers are built fresh on
 * every call because Firebase resets the internal state of a provider once it
 * is consumed by `signInWithPopup`; reusing a single instance across attempts
 * silently drops custom parameters (e.g. `prompt=select_account`).
 */

/** Google — always show the account chooser so multi-account users can switch. */
export function buildGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: "select_account" })
  // Request the scopes the hosted Turaen workspace relies on for identity.
  provider.addScope("email")
  provider.addScope("profile")
  return provider
}

/**
 * GitHub — requests the user's verified email, which GitHub only returns when
 * the `user:email` scope is present. Without it Firebase sign-in can succeed
 * while `user.email` stays null, breaking the Turaen account record.
 */
export function buildGithubProvider(): GithubAuthProvider {
  const provider = new GithubAuthProvider()
  provider.addScope("read:user")
  provider.addScope("user:email")
  return provider
}

export type SocialProviderId = "google" | "microsoft" | "github"

export function buildSocialProvider(id: SocialProviderId): AuthProvider {
  if (id === "microsoft") {
    const provider = new OAuthProvider("microsoft.com")
    provider.setCustomParameters({ prompt: "select_account" })
    return provider
  }
  return id === "github" ? buildGithubProvider() : buildGoogleProvider()
}

/**
 * Whether the current browser is one where `signInWithPopup` is unreliable and
 * `signInWithRedirect` should be preferred: in-app webviews (Facebook, Instagram,
 * some Electron shells), iOS Safari with third-party storage blocked, and any
 * environment that cannot open a popup window.
 *
 * `signInWithPopup` stays the default on desktop browsers where it gives the
 * smoothest experience and never loses the surrounding page state.
 */
export function preferRedirectSignIn(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false
  const ua = navigator.userAgent || ""
  const inAppWebview = /FBAN|FBAV|Instagram|Line\/|Twitter|Electron|; wv\)/i.test(ua)
  const iosSafari =
    /iP(hone|ad|od)/.test(ua) && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua)
  return inAppWebview || iosSafari
}

/* ----------------------------------------------------------------- errors */

/**
 * Maps a Firebase Auth error onto a short, human-readable message.
 *
 * The headline case is `auth/permission-denied-on-the-service` (Identity
 * Toolkit returns `PERMISSION_DENIED` / `CONFIGURATION_NOT_FOUND` for a bad
 * `authDomain`, a disabled identitytoolkit API, or an unwhitelisted request
 * origin). Rather than dumping the raw Firebase string we explain the fix.
 */
export function describeAuthError(error: unknown, provider?: string): string {
  const code = (error as { code?: string } | null)?.code ?? ""
  const rawMessage = error instanceof Error ? error.message : String(error ?? "")
  const method = provider ? `${provider} sign-in` : "This sign-in method"

  switch (code) {
    case "auth/permission-denied-on-the-service":
    case "auth/configuration-not-found":
    case "auth/operation-not-allowed":
      return `${method} is not enabled for this site. Try another sign-in method or contact support.`
    case "auth/unauthorized-domain":
      return `${method} is not available on this domain. Try the email code option or contact support.`
    case "auth/invalid-api-key":
    case "auth/api-key-not-valid":
      return "Sign-in is not configured correctly on this site. Please contact support."
    case "auth/email-already-in-use":
      return "An account with that email already exists. Log in instead."
    case "auth/invalid-email":
      return "That email address doesn’t look right."
    case "auth/weak-password":
      return "Choose a stronger password with at least 8 characters."
    case "auth/wrong-password":
    case "auth/invalid-credential":
    case "auth/user-not-found":
      return "Incorrect email or password."
    case "auth/too-many-requests":
      return "Too many attempts. Wait a moment and try again."
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
    case "auth/user-cancelled":
      return `${method} was cancelled. Try again when you’re ready.`
    case "auth/popup-blocked":
      return "Your browser blocked the sign-in popup. Allow popups for this site and retry."
    case "auth/account-exists-with-different-credential":
      return "You already have an account with this email. Sign in using your original method."
    case "auth/operation-not-supported-in-this-environment":
    case "auth/web-storage-unsupported":
      return `${method} needs browser storage. Open this page in your browser, or use an email code.`
    case "auth/network-request-failed":
      return "We couldn’t reach the sign-in service. Check your connection and try again."
    default:
      // Firebase surfaces "The requested action is invalid." for a stale or
      // mismatched OAuth request — most often a misconfigured `authDomain` or an
      // origin missing from Authorized domains. Map it to actionable guidance.
      if (/requested action is invalid/i.test(rawMessage)) {
        return `${method} could not complete. Start again, or use an email code.`
      }
      if (code || /^Firebase:/i.test(rawMessage)) return `${method} could not complete. Try again or choose another method.`
      return rawMessage || "Something went wrong. Please try again."
  }
}
