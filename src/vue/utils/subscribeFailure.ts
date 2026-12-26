/**
 * Human text for the legacy `Feeds/add` status codes.
 *
 * `addFeed` reports failure through these codes rather than an HTTP status, and
 * both the Add Feed tab and the Browse new feed dialog show them, so the
 * mapping lives here instead of being copied into each caller.
 */
export function subscribeFailure(code: number, fallback: string): string {
  switch (code) {
    case 2:
      return 'Specified URL seems to be invalid.';
    case 3:
      // The backend explains what to do instead ("Use its RSS or Atom URL");
      // its message wins when there is one.
      return fallback || "Specified URL doesn't seem to contain any feeds.";
    case 5:
      return "Couldn't download the specified URL.";
    case 6:
      return 'Invalid content.';
    case 8:
      return 'You are not allowed to perform this operation.';
    default:
      return fallback;
  }
}
