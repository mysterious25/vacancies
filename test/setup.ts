// node:test reads results from each test file's child process over stdout. The app logs
// emoji to stdout via console.log, which intermittently corrupts that stream
// ("Unable to deserialize cloned data due to invalid or unsupported version").
// Keep stdout clean during tests; console.warn/error go to stderr and stay visible.
console.log = () => {};
console.info = () => {};
