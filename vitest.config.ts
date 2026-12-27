// Some tests encrypt a lot or try thousands of cases. On a slow computer, the usual 5 seconds are not enough.
// The app for Android has packages and tests of its own (android/vitest.config.ts).
export default { test: { testTimeout: 30_000, exclude: ['**/node_modules/**', '**/dist/**', 'android/**'] } }
