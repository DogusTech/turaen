export const byokProviders = {
  "OpenAI GPT-4.1": { label: "OpenAI", model: "gpt-4.1", key: "turaen_openai_api_key" },
  "Anthropic Claude": { label: "Anthropic", model: "claude-sonnet-4-5", key: "turaen_anthropic_api_key" },
  OpenRouter: { label: "OpenRouter", model: "openai/gpt-4.1", key: "turaen_openrouter_api_key" },
  "Azure OpenAI": { label: "Azure OpenAI", model: "", key: "turaen_azure_api_key" },
} as const
export type ByokProvider = keyof typeof byokProviders
export function isByokProvider(value: unknown): value is ByokProvider {
  return typeof value === "string" && Object.hasOwn(byokProviders, value)
}
export function byokConfig(provider: ByokProvider) {
  const { key, model } = byokProviders[provider]
  if (typeof window === "undefined") return { key:"", model, resource:"" }
  return {
    key: sessionStorage.getItem(key) || localStorage.getItem(key) || "",
    model: localStorage.getItem(`${key}:model`) || model,
    resource: provider === "Azure OpenAI" ? localStorage.getItem("turaen_azure_resource") || "" : "",
  }
}
