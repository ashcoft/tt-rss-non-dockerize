const INTERACTIVE_SELECTOR =
  'a, button, summary, video, audio, iframe, input, select, textarea, label, details, [contenteditable="true"]';

/** True when a click should operate the content instead of opening the article. */
export const isInteractiveArticleTarget = (target: EventTarget | null): boolean => {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;

  const interactive = target.closest(INTERACTIVE_SELECTOR);
  return interactive !== null;
};
