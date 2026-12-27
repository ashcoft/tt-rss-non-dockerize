/**
 * Copy text to the clipboard.
 *
 * `navigator.clipboard` only exists in a secure context, and a self-hosted
 * instance reached over plain http is not one, so fall back to the
 * selection-based copy the legacy client used. Returns whether the text
 * reached the clipboard.
 */
export async function copyText(text: string): Promise<boolean> {
  if (!text) return false;

  const clipboard = (globalThis as { navigator?: Navigator }).navigator?.clipboard;

  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Denied permission or an insecure context: try the fallback instead.
    }
  }

  // Tests and non-browser callers have no document; there is nothing to fall back to.
  const doc = (globalThis as { document?: Document }).document;

  if (!doc || typeof doc.execCommand !== 'function') {
    return false;
  }

  const holder = doc.createElement('textarea');
  holder.value = text;
  holder.setAttribute('readonly', '');
  holder.style.position = 'fixed';
  holder.style.top = '0';
  holder.style.opacity = '0';
  doc.body.append(holder);
  holder.select();

  try {
    return doc.execCommand('copy');
  } catch {
    return false;
  } finally {
    holder.remove();
  }
}
