// Browser errors that come from code other apps put into our page, not ours.
// Sentry drops any error whose message matches (Sentry.init's ignoreErrors).
// Their stack frames point at the page itself (app:///), so denyUrls can't
// tell them apart: they're matched by message. Add one only after checking in
// Sentry that it never comes from our code.
export const IGNORED_BROWSER_ERRORS: RegExp[] = [
  // X's in-app browser on iPhone (updateGapFiller, updateFooterPositions).
  /Can't find variable: CONFIG\b/,
  // Firefox for iOS's own page scripts.
  /Can't find variable: __firefox__/,
  // Crypto wallet extensions and wallet apps' browsers.
  /window\.ethereum/,
  // In-app browsers on iOS talking to their native side (sendScrollEvent).
  /window\.webkit\.messageHandlers/,
];
