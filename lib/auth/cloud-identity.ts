/** Federated accounts authenticate by provider UID; never authorize by email address. */
export function cloudIdentity(provider: string | undefined, emailVerified: boolean | undefined) {
  return Boolean(provider && provider !== "anonymous" && (emailVerified ||
    provider === "google.com" || provider === "microsoft.com" || provider === "github.com"))
}
