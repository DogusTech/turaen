import "server-only"
import { cert, getApps, initializeApp } from "firebase-admin/app"
import { getAuth } from "firebase-admin/auth"
import { getFirestore } from "firebase-admin/firestore"

export function createFirebaseAdminApp() {
  const app = getApps().find(existing => existing.name === "[DEFAULT]")
  if (app) return app
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim()
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim()
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim().replace(/^["']|["']$/g, "").replace(/\\n/g, "\n")
  if (!clientEmail && !privateKey) return initializeApp(projectId ? { projectId } : undefined)
  if (!projectId || !clientEmail || !privateKey) throw new Error("Incomplete Firebase Admin service account configuration")
  return initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) })
}

export const getAdminAuth = () => getAuth(createFirebaseAdminApp())
export const getAdminDb = () => getFirestore(createFirebaseAdminApp())
