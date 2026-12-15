/** Only call for managed requests; the server also scopes each ID to its verified owner. */
export function cloudConversationId(localId: string) {
  const key = `turaen_cloud_session:${localId}`
  const saved = localStorage.getItem(key)
  if (saved && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(saved)) return saved
  const id = crypto.randomUUID()
  localStorage.setItem(key, id)
  return id
}
