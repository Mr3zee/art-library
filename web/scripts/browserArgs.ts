import type { LaunchOptions } from '@playwright/test'

export const ENGINES = ['firefox', 'webkit', 'chromium'] as const
export type Engine = (typeof ENGINES)[number]

/** Only a person sets `SHOW_BROWSER=1`, to watch a browser. Nothing else opens a window. */
const isVisible = process.env['SHOW_BROWSER'] === '1'

const COMMON = ['--mute-audio', '--ignore-gpu-blocklist']
/** Chromium with a graphics card. */
const CARD_ARGS = [...COMMON, '--enable-gpu']
/** Chromium that draws with the processor, as in the CI. */
const SOFTWARE_ARGS = [...COMMON, '--enable-unsafe-swiftshader']
/** The processor computes each pixel, and the tests of the CI read places and no pixels, so it draws only a few. */
export const SOFTWARE_DENSITY = 0.25

/**
 * How each automated browser starts: mute and without a window. On macOS, all three engines draw with the real graphics card without a
 * window too, see "Browsers without a window" in `README.md`.
 *
 * @param software Chromium draws with the processor
 * @param isSteady two pictures of the same page are equal, only in Firefox: the caret doesn't blink, and only a real motion of the pointer changes
 *   what is under it. Without this, Firefox sends the pointer again at some later time when the page moves below it.
 */
export function launchOptions(engine: Engine, { software = false, isSteady = false } = {}): LaunchOptions {
  const headless = !isVisible
  if (engine === 'firefox') return { headless, firefoxUserPrefs: { 'media.volume_scale': '0.0', ...(isSteady && { 'ui.caretBlinkTime': 0, 'layout.reflow.synthMouseMove': false }) } }
  // WebKit has no option for the volume.
  if (engine === 'webkit') return { headless }
  // The channel is the complete browser. Without it, Playwright starts a smaller program for tests.
  return software ? { headless, args: SOFTWARE_ARGS } : { headless, channel: 'chromium', args: CARD_ARGS }
}

const WINDOW_OPTION = /^--(?:headed|debug|ui)(?:$|=|-)/

/** Playwright opens a window for some options of its command line, and for a report. A configuration calls this first. */
export function refuseWindows(args: string[] = process.argv, env: NodeJS.ProcessEnv = process.env) {
  if (env['SHOW_BROWSER'] === '1') return
  const option = args.find((each) => WINDOW_OPTION.test(each)) ?? (env['PWDEBUG'] ? 'PWDEBUG' : undefined)
  if (option) throw new Error(`${option} opens a window on the screen of a person. Only a person who wants to watch sets SHOW_BROWSER=1.`)
  env['PLAYWRIGHT_HTML_OPEN'] = 'never'
}
