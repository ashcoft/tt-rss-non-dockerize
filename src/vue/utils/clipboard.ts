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

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Denied permission or an insecure context: try the fallback instead.
    }
  }

  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') {
    return false;
  }

  const holder = document.createElement('textarea');
  holder.value = text;
  holder.setAttribute('readonly', '');
  holder.style.position = 'fixed';
  holder.style.top = '0';
  holder.style.opacity = '0';
  document.body.append(holder);
  holder.select();

  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    holder.remove();
  }
}
