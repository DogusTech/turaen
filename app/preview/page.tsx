import { WorkspacePreview } from "@/components/ai/workspace-preview"
import { discoveryMetadata } from "@/lib/discovery-pages"

export const metadata = discoveryMetadata("preview")

export default function PreviewPage() {
  return <WorkspacePreview />
}
