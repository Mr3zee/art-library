const COMMON = ['--mute-audio', '--ignore-gpu-blocklist']
/** Chromium with a graphics card. */
export const CARD_ARGS = [...COMMON, '--enable-gpu']
/** Chromium that draws with the processor, as in the CI. */
export const SOFTWARE_ARGS = [...COMMON, '--enable-unsafe-swiftshader']
