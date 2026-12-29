import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter'

/**
 * One line for each skipped or flaky test, with its name. Playwright's `dot` reporter runs next to it: that one prints the failures in full
 * and the counts, but it only counts the skipped tests.
 */
export default class Quiet implements Reporter {
  onTestEnd(test: TestCase, result: TestResult) {
    const note = result.status === 'skipped' ? 'SKIPPED' : result.status === 'passed' && result.retry > 0 ? 'FLAKY' : null
    if (!note) return
    const [, project = '', , ...titles] = test.titlePath()
    console.log(`\n${note} [${project}] ${test.location.file.split('/').at(-1) ?? ''}:${String(test.location.line)} › ${titles.join(' › ')}`)
  }

  printsToStdio() {
    return false
  }
}
