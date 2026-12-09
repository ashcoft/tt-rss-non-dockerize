import { customRef, onUnmounted, type Ref } from 'vue';

/**
 * A string ref that clears itself after `timeoutMs`.
 *
 * Dialog panels assign status text directly (`message.value = ...`). Wrapping
 * that ref makes every existing alert transient without changing each call
 * site. A new message restarts the timer.
 */
export function useTransientRef(timeoutMs = 6000): Ref<string> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let value = '';

  const clearTimer = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const message = customRef<string>((track, trigger) => ({
    get() {
      track();
      return value;
    },
    set(next) {
      value = next;
      trigger();
      clearTimer();

      if (next) {
        timer = setTimeout(() => {
          value = '';
          trigger();
          timer = null;
        }, timeoutMs);
      }
    },
  }));

  onUnmounted(clearTimer);
  return message;
}
