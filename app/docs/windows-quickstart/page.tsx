import { Guide } from "@/components/site/guide"
import { STORE_URL } from "@/components/turaen-landing/data"
import { discoveryMetadata, discoveryPages } from "@/lib/discovery-pages"

export const metadata = discoveryMetadata("windows")
const [path, headline, description] = discoveryPages.windows

export default function WindowsQuickstart() {
  return <Guide page="windows">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
      "@context": "https://schema.org", "@type": "TechArticle", headline, description,
      url: `https://turaen.com${path}`, author: { "@id": "https://turaen.com/#organization" },
    }) }} />
    <section><h2>1. Install on Windows</h2><p>On Windows 10 or 11, <a href={STORE_URL}>get Turaen from the Microsoft Store</a>, install it and select Open. You can use local Ollama as a guest. For other model options, see <a href="/get-started">Turaen onboarding</a>.</p>
      <p>If you see a sample file tree in the <a href="/preview">browser preview</a>, open the installed <a href="/">Windows coding workspace</a> instead. The preview cannot access your files.</p></section>
    <section><h2>2. Open a repository folder</h2><p>Use the desktop folder picker to open a small Git repository you know. Ask the agent to find a file by name and describe it before requesting changes.</p>
      <p>If an existing project opens but access is denied, select the folder again. The desktop checks the folder grant before allowing workspace tools to use it.</p></section>
    <section><h2>3. Connect local Ollama</h2><p>Start Ollama on Windows. In PowerShell, run <code>ollama list</code>. If you need a coding model, run <code>ollama pull qwen2.5-coder:3b</code>, then select that installed model under Local (Ollama) in Turaen. To check inference before connecting a folder, follow the <a href="/blog/ollama-coding-windows-local-terminal">PowerShell terminal walkthrough</a>.</p>
      <p>If the model is missing, check that the pull finished and the local service is reachable at <code>127.0.0.1:11434</code>. Azure Ollama is a separate hosted option, not a connection to your machine.</p></section>
    <section><h2>4. Make one reviewable edit</h2><p>Select Manual Review. Try: “Read README.md and correct one typo. Show the diff.” Substitute a file with a known typo. Check the path and changed lines before approving the write.</p>
      <p>If an edit does not match, ask the agent to reread the relevant lines. The compact local agent checks edits against the last read slice and the current file. A read-only question cannot apply an edit.</p></section>
    <section><h2>5. Check the result</h2><p>Ask the agent to run <code>git diff --check</code> in your Git workspace. Review the command before approving it, then inspect its output and exit code. This checks whitespace, not behavior. For a code edit, also run the repository's documented test for the changed code.</p>
      <p>Strict local-only mode blocks subprocesses in the compact agent because commands are not network-isolated. To keep that setting, run the check yourself in PowerShell from the same repository.</p></section>
  </Guide>
}
