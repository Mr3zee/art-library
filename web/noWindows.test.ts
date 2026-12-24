import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { refuseWindows } from './scripts/browserArgs.ts'

/** The launcher, and this file with the forbidden words. */
const ALLOWED = ['web/scripts/browserArgs.ts', 'web/scale/silent.ts', 'web/noWindows.test.ts']
const LAUNCHER = 'Start a browser with launch() of web/scale/silent.ts.'
const RULES: [RegExp, string][] = [
  [/\b(?:chromium|firefox|webkit)\s*(?:\.|\[\s*['"])\s*(?:launch|connect)/, LAUNCHER],
  [/\blaunch(?:PersistentContext|Server)\b/, LAUNCHER],
  // Another name for an engine hides its call.
  [/\bimport\s*\{[^}]*\b(?:chromium|firefox|webkit)\b[^}]*\}\s*from\s*['"](?:@playwright\/test|playwright(?:-\w+)?)['"]/, LAUNCHER],
  [/\bheadless['"]?\s*[:=](?!=)/, 'Only the launcher decides about a window.'],
  [/(?:^|[\s'"`])--(?:headed|ui|debug)\b|\bPWDEBUG\b|\bplaywright (?:codegen|open|show-report|show-trace)\b/, 'This opens a window.'],
  [/\bSHOW_BROWSER=/, 'Only a person sets SHOW_BROWSER.'],
]

const findWindows = (text: string) => RULES.flatMap(([pattern, reason]) => (pattern.test(text) ? [reason] : []))

const root = fileURLToPath(new URL('..', import.meta.url))
function filesOf(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return ['node_modules', 'dist', '.git'].includes(entry.name) ? [] : filesOf(path)
    return /\.(?:[cm]?[jt]sx?|sh|json)$/.test(entry.name) ? [path] : []
  })
}

void test('nothing outside the launcher opens a browser window', () => {
  // The container of `tools/ci-like.sh` can lack a directory.
  const files = ['web', 'tools', 'deploy'].map((name) => join(root, name)).filter((path) => existsSync(path)).flatMap(filesOf)
  assert.ok(files.length > 100)
  const problems = files.flatMap((path) => {
    const name = relative(root, path)
    return ALLOWED.includes(name) ? [] : findWindows(readFileSync(path, 'utf8')).map((reason) => `${name}: ${reason}`)
  })
  assert.deepEqual(problems, [])
})

void test('the check finds each way to a window', () => {
  for (const text of [
    'await firefox.launch()', 'chromium\n  .launch({})', "webkit['launch']()", 'type.launchPersistentContext(profile)', "import { test, chromium } from '@playwright/test'",
    "import { firefox as browser } from 'playwright-core'", '{ headless: false }', '{ headless: !values.headed }', '"test:watch": "playwright test --headed"', 'pnpm test:quick --ui', 'PWDEBUG=1 pnpm test',
    'playwright show-report', 'SHOW_BROWSER=1 pnpm test:quick',
  ]) assert.notDeepEqual(findWindows(text), [], text)
  for (const text of ["const browser = await launch('firefox')", 'this.launch(actor)', "import { expect, type Page } from '@playwright/test'", 'node headless/run.ts']) assert.deepEqual(findWindows(text), [], text)
})

void test('Playwright refuses the options that open a window, except for a person', () => {
  for (const option of ['--headed', '--debug', '--ui', '--ui-port=0']) {
    assert.throws(() => { refuseWindows(['node', 'playwright', 'test', option], {}) }, /opens a window/)
    refuseWindows(['node', 'playwright', 'test', option], { SHOW_BROWSER: '1' })
  }
  assert.throws(() => { refuseWindows([], { PWDEBUG: '1' }) }, /opens a window/)
  const env: NodeJS.ProcessEnv = {}
  refuseWindows(['node', 'playwright', 'test', '--grep', 'the lamp'], env)
  assert.equal(env['PLAYWRIGHT_HTML_OPEN'], 'never')
})
