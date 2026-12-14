"use client"

import {
  GithubAuthProvider,
  GoogleAuthProvider,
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

export type SocialProviderId = "google" | "github"

export function buildSocialProvider(id: SocialProviderId): AuthProvider {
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
export function describeAuthError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code ?? ""
  const rawMessage = error instanceof Error ? error.message : String(error ?? "")

  switch (code) {
    case "auth/permission-denied-on-the-service":
    case "auth/configuration-not-found":
    case "auth/operation-not-allowed":
      return (
        "Authentication is not fully configured for this domain yet. " +
        "Enable Email/Password + the Google and GitHub sign-in providers in the " +
        "Firebase console, add this domain to Authentication → Settings → " +
        "Authorized domains, and make sure the Identity Toolkit API is enabled."
      )
    case "auth/unauthorized-domain":
      return (
        "This domain is not authorised for sign-in. Add it under Firebase → " +
        "Authentication → Settings → Authorized domains, then try again."
      )
    case "auth/invalid-api-key":
    case "auth/api-key-not-valid":
      return "The Firebase API key is invalid or restricted. Check the web API key in the Firebase console."
    case "auth/email-already-in-use":
      return "An account with that email already exists. Log in instead."
    case "auth/invalid-email":
      return "That email address doesn’t look right."
    case "auth/weak-password":
      return "Choose a stronger password — at least 6 characters."
    case "auth/wrong-password":
    case "auth/invalid-credential":
    case "auth/user-not-found":
      return "Incorrect email or password."
    case "auth/too-many-requests":
      return "Too many attempts. Wait a moment and try again."
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "The sign-in window was closed before it finished."
    case "auth/popup-blocked":
      return "Your browser blocked the sign-in popup. Allow popups for this site and retry."
    case "auth/account-exists-with-different-credential":
      return "An account already exists with this email using a different sign-in method."
    case "auth/network-request-failed":
      return "Network error while contacting Firebase. Check your connection and try again."
    default:
      // Firebase surfaces "The requested action is invalid." for a stale or
      // mismatched OAuth request — most often a misconfigured `authDomain` or an
      // origin missing from Authorized domains. Map it to actionable guidance.
      if (/requested action is invalid/i.test(rawMessage)) {
        return (
          "Google / GitHub sign-in could not complete because this domain isn’t " +
          "authorised. Add the site origin (for example turaen.com) under Firebase → " +
          "Authentication → Settings → Authorized domains, confirm " +
          "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN is <project>.firebaseapp.com, and retry."
        )
      }
      return rawMessage || "Something went wrong. Please try again."
  }
}
