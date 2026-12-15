/** Federated accounts authenticate by provider UID; never authorize by email address. */
export function cloudIdentity(provider: string | undefined, emailVerified: boolean | undefined, email?: unknown, otpEmail?: unknown) {
  return Boolean(provider && provider !== "anonymous" && (emailVerified ||
    (provider === "custom" && typeof email === "string" && email.trim() !== "" && otpEmail === email.trim().toLowerCase()) ||
    provider === "google.com" || provider === "microsoft.com" || provider === "github.com"))
}
