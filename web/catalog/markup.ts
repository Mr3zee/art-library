import type { Result } from './results.ts'

export const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

/** The name of a picture on the sheet of its element. */
export const stillKey = ({ state, view, light }: Pick<Result['stills'][number], 'state' | 'view' | 'light'>) => `${state}, ${view}, ${light}`
