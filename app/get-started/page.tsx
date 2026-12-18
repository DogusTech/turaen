import type { Metadata } from "next"
import { GetStartedClient } from "@/components/auth/get-started-client"

const title = "Get started: Download Turaen or choose a model"
const description = "Download Turaen for Windows or choose a model in the workspace setup. Use local Ollama without an account, or sign in for cloud models and Night Shift."
export const metadata: Metadata = {
  title, description,
  alternates: { canonical: "/get-started" },
  openGraph: { title, description, url: "/get-started" },
  robots: { index: true, follow: true },
}

export default function GetStartedPage() {
  return <GetStartedClient />
}
