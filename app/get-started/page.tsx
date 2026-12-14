import type { Metadata } from "next"
import { GetStartedClient } from "@/components/auth/get-started-client"

export const metadata: Metadata = {
  title: "Get started — Turaen",
  description:
    "Create a free Turaen account for Overnight Cloud and sync, log in to an existing account, or continue as a guest in Local Mode with zero login required.",
  robots: { index: true, follow: true },
}

/**
 * Get Started — the three-path entry into Turaen (Reference Image 2 card):
 * Sign Up (free account for Overnight Cloud & sync) · Log In · Continue as
 * Guest (Local Mode, zero account). Used as the auth entry the desktop app
 * opens externally, returning through the `turaen://auth-callback` deep link.
 */
export default function GetStartedPage() {
  return <GetStartedClient />
}
