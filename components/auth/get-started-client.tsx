"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { WorkspaceOnboarding } from "@/components/ai/workspace-onboarding"
import { WorkspaceSettingsProvider, useWorkspaceSettings } from "@/components/ai/workspace-settings"
import { writeStorage } from "@/lib/storage-keys"
import { STORE_URL } from "@/components/turaen-landing/data"
import { CampaignLink } from "@/components/site/campaign-link"

function PublicOnboarding() {
  const { settings, update } = useWorkspaceSettings()
  const router = useRouter()
  const [error, setError] = useState("")
  function enterWorkspace(choice: string) {
    const local = settings.defaultModel.startsWith("Local (Ollama)::") ? settings.defaultModel : "Local (Ollama)::qwen2.5-coder:3b"
    update({ defaultModel: choice === "Local (Ollama)::auto" ? local : choice })
    if (!writeStorage("turaen_setup_complete", "1")) {
      setError("Allow browser storage to save your setup and enter the workspace.")
      return
    }
    router.push("/mac-test")
  }
  return <main className="flex h-dvh flex-col bg-[#fafafa]">
    {error && <p role="alert" className="p-3 text-red-700">{error}</p>}
    <WorkspaceOnboarding publicEntry localOnly={settings.localOnly} onChoose={enterWorkspace} />
  </main>
}

export function GetStartedClient() {
  return <WorkspaceSettingsProvider fallback={<main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-5 px-5 text-center">
    <h1 className="text-4xl font-semibold">Get started with Turaen</h1>
    <p><CampaignLink className="underline" href={STORE_URL}>Install the Windows app</CampaignLink> to work on a local repository. Follow the <a className="underline" href="/docs/windows-quickstart">Windows quickstart</a> to connect Ollama and review your first edit.</p>
    <p role="status">Loading workspace settings for model selection.</p>
  </main>}><PublicOnboarding /></WorkspaceSettingsProvider>
}
