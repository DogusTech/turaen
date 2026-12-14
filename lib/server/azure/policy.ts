import { z } from "zod"

const id = z.string().uuid().transform(v => v.toLowerCase())
const count = z.number().int().min(0).max(1000000)
const sensitive = /```|-----BEGIN [\w ]*PRIVATE KEY-----|(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{12,}|github_pat_|AKIA[0-9A-Z]{16}|eyJ[\w-]+\.[\w-]+\.[\w-]+)|(?:password|token|secret|api[_-]?key|AccountKey|SharedAccessSignature)\s*[:=]\s*\S/i
export const hostedInput = z.object({
  consent: z.literal(true), requestId: id,
  prompt: z.string().trim().min(1).max(2000).refine(v => !sensitive.test(v), "Use a public task description without credentials or code blocks."),
}).strict()
export const sessionInput = z.object({
  eventId: id, execution: z.enum(["local", "cloud"]), outcome: z.enum(["completed", "failed", "cancelled"]),
  durationMs: z.number().int().min(0).max(7 * 86400000),
}).strict()
const countSnapshot = z.object({
  snapshotId: id, cloudConsent: z.literal(true), kind: z.enum(["snapshot", "diff"]),
  filesChanged: count, testsPassed: count, testsFailed: count,
}).strict()

const base64 = (min: number, max: number) => z.string().min(4 * Math.ceil(min / 3)).max(4 * Math.ceil(max / 3)).refine(value => {
  if (value.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(value)) return false
  const bytes = Buffer.from(value, "base64")
  return bytes.length >= min && bytes.length <= max && bytes.toString("base64") === value
})
export const encryptedSnapshot = z.object({
  snapshotId: id, cloudConsent: z.literal(true), ciphertext: base64(17, 256 * 1024),
  iv: base64(12, 12), salt: base64(16, 16),
}).strict()
export const snapshotInput = z.union([countSnapshot, encryptedSnapshot])
export const snapshotId = id
