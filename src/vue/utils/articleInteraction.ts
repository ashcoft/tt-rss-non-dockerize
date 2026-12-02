const INTERACTIVE_SELECTOR =
  'a, button, summary, video, audio, iframe, input, select, textarea, label, details, [contenteditable="true"]';

/** True when a click should operate the content instead of opening the article. */
export const isInteractiveArticleTarget = (target: EventTarget | null): boolean =>
  typeof HTMLElement !== 'undefined' &&
  target instanceof HTMLElement &&
  target.closest(INTERACTIVE_SELECTOR) !== null;
