/**
 * Multimodal message types shared by the Next.js route handler, the Electron
 * main process and client components.
 *
 * A `content` value may be a plain string (text-only, the original shape) or an
 * ordered array of parts (multimodal). Keeping both shapes valid means every
 * existing text-only call site keeps working unchanged.
 *
 * This module is intentionally dependency-free so it can be imported from a
 * client component, a route handler or the Electron main process.
 */

/** A single text part in an OpenAI-compatible content array. */
export interface TextContentPart {
  type: "text"
  text: string
}

/** A single image part; `url` is a `data:` URL (base64) or a remote URL. */
export interface ImageContentPart {
  type: "image_url"
  image_url: { url: string }
}

export type ContentPart = TextContentPart | ImageContentPart

/** OpenAI-compatible message whose content may be text-only or multimodal. */
export interface MultimodalMessage {
  role: string
  content: string | ContentPart[]
}

/** Ollama chat message: text `content` plus an optional base64 `images` array. */
export interface OllamaChatMessage {
  role: string
  content: string
  /** Raw base64 (no `data:` prefix) — Ollama's documented vision field. */
  images?: string[]
}

export const DATA_URL_PATTERN = /^data:(image\/[a-zA-Z0-9.+-]+)?;base64,/
const IMAGE_URL_PATTERN = /^https?:\/\//i

/** True when a value is an array of OpenAI-style content parts. */
export function isContentParts(value: unknown): value is ContentPart[] {
  return Array.isArray(value)
}

/** Plain-text rendering of any message content (used for logs and prompts). */
export function contentToText(content: string | ContentPart[] | undefined): string {
  if (!content) return ""
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content
    .map((part) => {
      if (!part || typeof part !== "object") return ""
      if (part.type === "text") return String((part as TextContentPart).text ?? "")
      if (part.type === "image_url") return "[attached image]"
      return ""
    })
    .filter(Boolean)
    .join("\n")
}

/** All image parts contained in a message, in order. */
export function extractImageParts(content: string | ContentPart[] | undefined): string[] {
  if (!content || typeof content === "string") return []
  if (!Array.isArray(content)) return []
  return content
    .filter((part): part is ImageContentPart => Boolean(part) && part.type === "image_url")
    .map((part) => String(part.image_url?.url ?? ""))
    .filter(Boolean)
}

/**
 * Strips a `data:image/...;base64,` prefix, returning raw base64.
 *
 * Ollama's `/api/chat` expects bare base64 in `images`, so this both validates
 * the source and produces the field the runtime reads.
 */
export function dataUrlToBase64(url: string): string {
  const value = String(url ?? "")
  if (!DATA_URL_PATTERN.test(value)) return ""
  return value.replace(DATA_URL_PATTERN, "")
}

/** True when the value carries a usable image payload. */
export function isImageSource(url: string): boolean {
  const value = String(url ?? "")
  return DATA_URL_PATTERN.test(value) || IMAGE_URL_PATTERN.test(value)
}

/** Builds a text-only content array from a string (or passes arrays through). */
export function toContentParts(content: string | ContentPart[]): ContentPart[] {
  if (Array.isArray(content)) return content
  const text = String(content ?? "")
  return text ? [{ type: "text", text }] : []
}

/**
 * Converts a multimodal message to Ollama's `{ role, content, images }` shape.
 *
 * Image parts become bare base64 entries in `images`; text parts are joined
 * into `content`. Remote (non-base64) image URLs are described inline because
 * Ollama only accepts base64, so the model still learns an image was attached.
 */
export function toOllamaMessage(message: MultimodalMessage): OllamaChatMessage {
  const { role } = message
  if (typeof message.content === "string") return { role, content: message.content }

  const base64Images: string[] = []
  const remoteImages: string[] = []
  const textParts: string[] = []

  for (const part of message.content) {
    if (!part || typeof part !== "object") continue
    if (part.type === "text") {
      textParts.push(String((part as TextContentPart).text ?? ""))
      continue
    }
    if (part.type === "image_url") {
      const url = String((part as ImageContentPart).image_url?.url ?? "")
      const base64 = dataUrlToBase64(url)
      if (base64) base64Images.push(base64)
      else if (url) remoteImages.push(url)
    }
  }

  const notes = remoteImages.map((url) => `[attached image URL: ${url}]`)
  const content = [...textParts.filter(Boolean), ...notes].join("\n")
  const result: OllamaChatMessage = { role, content }
  if (base64Images.length) result.images = base64Images
  return result
}

/** True when any message in the conversation carries an attached image. */
export function conversationHasImages(messages: MultimodalMessage[] | undefined): boolean {
  if (!Array.isArray(messages)) return false
  return messages.some((message) => extractImageParts(message?.content).length > 0)
}