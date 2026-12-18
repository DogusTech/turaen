import { Guide } from "@/components/site/guide"
import { discoveryMetadata } from "@/lib/discovery-pages"
import { STORE_URL } from "@/components/turaen-landing/data"

export const metadata = discoveryMetadata("changelog")
const commits = "https://github.com/DogusTech/turaen/commit/"

export default function Changelog() {
  return <Guide page="changelog">
    <section><h2><time dateTime="2026-12-17">17 Dec 2026</time></h2>
      <p><strong>Web source.</strong> The landing page adopted Geist Sans and tied the inline Pro price label to the checkout pricing helper. <a href={commits + "66d8d7d2c58a3defd162e4edcc1d069fcb93b4fc"}>View the change</a>.</p></section>
    <section><h2><time dateTime="2026-12-16">16 Dec 2026</time></h2>
      <p><strong>Web source.</strong> Added a <a href="/preview">browser workspace preview</a> with sample files, diffs and terminal output. <a href={commits + "4b47d0427622a8504740f69ad3dd867081ebed93"}>View the change</a>.</p>
      <p><strong>Desktop source.</strong> The <a href={commits + "60b6876fc2b966c7410a1f98f855dae8847819a1"}>desktop package version changed to 0.1.15</a>. This is a source version, not a Store release date.</p></section>
    <section><h2>What can I install?</h2><p>Use the <a href={STORE_URL}>Microsoft Store listing</a> for the build offered to your device. A commit or version bump does not establish that a build has passed Store publication.</p>
      <p>See how the <a href="/">Windows coding workspace</a> handles edits, or follow the <a href="/docs/windows-quickstart">Ollama setup and first diff</a> on your machine.</p></section>
  </Guide>
}
