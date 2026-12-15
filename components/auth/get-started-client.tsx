"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { WorkspaceOnboarding } from "@/components/ai/workspace-onboarding"
import { WorkspaceSettingsProvider, useWorkspaceSettings } from "@/components/ai/workspace-settings"
import { writeStorage } from "@/lib/storage-keys"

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
    <WorkspaceOnboarding localOnly={settings.localOnly} onChoose={enterWorkspace} />
  </main>
}

export function GetStartedClient() {
  return <WorkspaceSettingsProvider><PublicOnboarding /></WorkspaceSettingsProvider>
}
