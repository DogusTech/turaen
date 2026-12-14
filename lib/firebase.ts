import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { getAuth, Auth, setPersistence, browserLocalPersistence } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

/**
 * Turaen Firebase bootstrap.
 *
 * `authDomain` matters: the custom domain `turaen.com` is the visible auth
 * origin so OAuth/email redirects never surface `firebaseapp.com` to the user.
 * Because `turaen.com` is not a Firebase-managed host, its `__/auth/*` and
 * `__/firebase/*` trees must be proxied to the managed
 * `<project>.firebaseapp.com` handler (see `__/auth/:path*` /
 * `__/firebase/:path*` in next.config.mjs). We therefore:
 *
 *   1. Default `authDomain` to `turaen.com` unless an explicit
 *      `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` is provided (trimmed to avoid a stray
 *      leading/trailing space, which yields `auth/invalid-api-key` or a redirect
 *      mismatch).
 *   2. Proxy both Firebase trees through the Next.js rewrites (see
 *      `next.config.mjs`) so the custom authDomain keeps working — without them
 *      every Identity Toolkit call answers
 *      `auth/permission-denied-on-the-service`.
 */
const projectId = readEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID") || "togetlink-7beaf";

function readEnv(name: string): string | undefined {
  const raw = process.env[name];
  if (typeof raw !== "string") return undefined;
  // Guard against accidental trailing/leading whitespace (a leading space in an
  // API key or authDomain yields auth/invalid-api-key or a redirect mismatch).
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

const firebaseConfig = {
  apiKey: readEnv("NEXT_PUBLIC_FIREBASE_API_KEY") || "AIzaSyAozBBvxswOapfcm8E19PKn1CoBcQbi77I",
  // Custom auth origin: production always signs in on turaen.com so the OAuth
  // popup/redirect never exposes `.firebaseapp.com`. The `__/auth/*` and
  // `__/firebase/*` rewrites in next.config.mjs proxy the managed Firebase
  // handler underneath this domain.
  //
  // Normalize the value into a *bare host*: strip any scheme (`https://`) and
  // any trailing slash, then trim. A stray scheme or trailing slash makes
  // Identity Toolkit build a malformed `__/auth/handler` URL, which surfaces as
  // `auth/permission-denied-on-the-service` or "The requested action is
  // invalid." during `signInWithPopup`.
  authDomain: (process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "turaen.com")
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "")
    .trim(),
  projectId,
  storageBucket:
    readEnv("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET") || `${projectId}.firebasestorage.app`,
  messagingSenderId: readEnv("NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID") || "49036602621",
  appId: readEnv("NEXT_PUBLIC_FIREBASE_APP_ID") || "1:49036602621:web:8764308bb34f38b8422294",
  measurementId: readEnv("NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID"),
};

const app: FirebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

let auth: Auth;
try {
  auth = getAuth(app);
  // Persist the session locally so a desktop hand-off survives the browser tab
  // closing before the `turaen://` deep link is confirmed.
  void setPersistence(auth, browserLocalPersistence).catch(() => undefined);
} catch {
  auth = {} as Auth;
}

const db = getFirestore(app);

export { app, auth, db, firebaseConfig };
