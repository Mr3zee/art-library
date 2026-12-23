const COMMON = ['--mute-audio', '--ignore-gpu-blocklist']
/** Chromium with a graphics card. */
export const CARD_ARGS = [...COMMON, '--enable-gpu']
/** Chromium that draws with the processor, as in the CI. */
export const SOFTWARE_ARGS = [...COMMON, '--enable-unsafe-swiftshader']
/** The processor computes each pixel, and the tests of the CI read places and no pixels, so it draws only a few. */
export const SOFTWARE_DENSITY = 0.25
