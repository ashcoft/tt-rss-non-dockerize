/**
 * Long-press → contextmenu for touch devices.
 *
 * iOS Safari does not fire `contextmenu` on a long press, and wide touch
 * devices (iPads) have no right-click either. Timing the press here and
 * dispatching a synthetic event keeps the existing row menus reachable at
 * every width, not only in the phone drawer.
 */

import { onMounted, onUnmounted, type Ref } from 'vue';

const LONG_PRESS_MS = 600;
const MOVE_SLOP_PX = 10;

export function useLongPressContextMenu(container: Ref<HTMLElement | null>): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { id: number; x: number; y: number; target: HTMLElement } | null = null;
  let swallowUntil = 0;

  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    pending = null;
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType !== 'touch' || !event.isPrimary) return;
    cancel();
    pending = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      target: event.target as HTMLElement,
    };
    timer = setTimeout(() => {
      const press = pending;
      cancel();
      if (!press) return;
      // Swallow the compatibility click that follows the finger lift.
      swallowUntil = Date.now() + 700;
      press.target.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: press.x,
          clientY: press.y,
          view: window,
        })
      );
    }, LONG_PRESS_MS);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!pending || event.pointerId !== pending.id) return;
    if (
      Math.abs(event.clientX - pending.x) > MOVE_SLOP_PX ||
      Math.abs(event.clientY - pending.y) > MOVE_SLOP_PX
    ) {
      cancel();
    }
  };

  const onClickCapture = (event: MouseEvent) => {
    if (Date.now() >= swallowUntil) return;
    swallowUntil = 0;
    event.preventDefault();
    event.stopPropagation();
  };

  // A new touch is a new interaction. Clearing here keeps the guard from
  // swallowing the tap on a context-menu item when the browser did not send a
  // compatibility click after the long-press release.
  const onDocumentPointerDown = () => {
    swallowUntil = 0;
  };

  onMounted(() => {
    const element = container.value;
    if (!element) return;
    element.addEventListener('pointerdown', onPointerDown, { passive: true });
    element.addEventListener('pointermove', onPointerMove, { passive: true });
    element.addEventListener('pointerup', cancel, { passive: true });
    element.addEventListener('pointercancel', cancel, { passive: true });
    document.addEventListener('pointerdown', onDocumentPointerDown, true);
    document.addEventListener('click', onClickCapture, true);
  });

  onUnmounted(() => {
    const element = container.value;
    if (element) {
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', cancel);
      element.removeEventListener('pointercancel', cancel);
    }
    document.removeEventListener('pointerdown', onDocumentPointerDown, true);
    document.removeEventListener('click', onClickCapture, true);
    cancel();
  });
}
