import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { getAuth, Auth, setPersistence, browserLocalPersistence } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

/**
 * Turaen Firebase bootstrap.
 *
 * `authDomain` matters: when the app is served from a custom domain (e.g.
 * `turaen.com`) the Firebase OAuth/email handlers live on
 * `<project>.firebaseapp.com`. If `authDomain` points at a domain whose
 * `__/auth/handler` is not proxied, Firebase answers every Identity Toolkit
 * call with `auth/permission-denied-on-the-service`. We therefore:
 *
 *   1. Default `authDomain` to `<projectId>.firebaseapp.com` unless an explicit
 *      `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` is provided.
 *   2. Proxy `__/auth/*` to the Firebase handler through the Next.js rewrites
 *      (see `next.config.mjs`) so a custom authDomain keeps working too.
 */
const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "togetlink-7beaf";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyAozBBvxswOapfcm8E19PKn1CoBcQbi77I",
  // A bare custom domain without a proxied `__/auth/handler` is the single most
  // common cause of `auth/permission-denied-on-the-service`. Prefer the managed
  // firebaseapp.com handler unless an explicit (proxied) domain is configured.
  authDomain:
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`,
  projectId,
  storageBucket:
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || `${projectId}.firebasestorage.app`,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "49036602621",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "1:49036602621:web:8764308bb34f38b8422294",
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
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
