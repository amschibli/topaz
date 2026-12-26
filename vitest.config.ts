// Some tests encrypt a lot or try thousands of cases. On a slow computer, the usual 5 seconds are not enough.
export default { test: { testTimeout: 30_000 } }
