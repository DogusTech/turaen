export const metadata = { title: "About Turaen", alternates: { canonical: "/about" } }

export default function AboutPage() {
  return (
    <div className="container mx-auto p-4 pt-6 md:p-6 lg:px-8 xl:px-12 2xl:px-16 mb-8">
      <h1 className="text-3xl font-bold leading-tight text-gray-900 mb-4">
        About Turaen
      </h1>

      <div className="text-lg leading-relaxed text-gray-500">
        Turaen is a Windows coding workspace built by Aeternexus, Inc. Use an installed Ollama model to work on a selected repository, review edits and check the result. Start with the <a className="underline" href="/docs/windows-quickstart">Windows quickstart</a>.
      </div>

    </div>
  );
}
