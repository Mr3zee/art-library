const given: unknown = import.meta.env['VITE_APP_VERSION']

/** The version of the app, or an empty text in a build without one. */
export const VERSION = typeof given === 'string' ? given : ''
