"use client"

import React from "react"
import { IdeaAIInterfaceMac } from "@/components/ai/idea-ai-interface-mac"

interface StartupErrorBoundaryState {
  hasError: boolean
  errorMessage: string
}

class StartupErrorBoundary extends React.Component<
  { children: React.ReactNode },
  StartupErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, errorMessage: "" }
  }

  static getDerivedStateFromError(error: Error): StartupErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || "Unexpected startup error.",
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("[MacTestPage] Startup error caught by boundary:", error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen w-full flex-col items-center justify-center bg-[#0a0a0a] p-6 text-center text-[#fafafa]">
          <h1 className="text-lg font-semibold tracking-tight">Workspace failed to initialize</h1>
          <p className="mt-2 max-w-md text-sm text-[#999999]">{this.state.errorMessage}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-medium text-white transition hover:bg-white/20"
          >
            Reload workspace
          </button>
        </div>
      )
    }

    return this.props.children
  }
}

export default function MacTestPage() {
  return (
    <StartupErrorBoundary>
      <IdeaAIInterfaceMac />
    </StartupErrorBoundary>
  )
}
