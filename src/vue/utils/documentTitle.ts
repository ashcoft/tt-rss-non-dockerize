/** Tab title, mirroring the legacy client's `App.updateTitle()`. */
export function formatDocumentTitle(unread: number): string {
  return unread > 0 ? `(${unread}) Tiny Tiny RSS` : 'Tiny Tiny RSS';
}
