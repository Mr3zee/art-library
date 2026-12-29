/**
 * A run prints its failures, its skipped and flaky tests, and its counts. Each passed test would be one more line, and agents read this output.
 * The CI keeps one line for each test, because `pnpm test:times` and tools/ci-results.mjs read its log. So does `tools/verify.sh`, and so does
 * `REPORTER=list`.
 */
export const printsEachTest = Boolean(process.env['CI']) || process.env['REPORTER'] === 'list'
