import type { Metadata } from "next"
import { GetStartedClient } from "@/components/auth/get-started-client"

export const metadata: Metadata = {
  title: "Get started — Turaen",
  description:
    "Create a free Turaen account for Overnight Cloud and sync, log in to an existing account, or continue as a guest in Local Mode with zero login required.",
  robots: { index: true, follow: true },
}

/**
 * turaen.com/get-started — the three-path entry into Turaen (rewritten here by
 * proxy.ts). Mirror of app/get-started/page.tsx.
 */
export default function TuraenGetStartedPage() {
  return <GetStartedClient />
}
