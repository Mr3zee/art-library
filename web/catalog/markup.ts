import type { Result } from './results.ts'

export const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

/** A value as JSON for an attribute in single quotes. JSON is full of double quotes, and `escape` makes six characters of each. */
export const jsonIn = (value: unknown) => JSON.stringify(value).replaceAll('&', '&amp;').replaceAll("'", '&#39;')

/** The name of a picture on the sheet of its element. */
export const stillKey = ({ state, view, light }: Pick<Result['stills'][number], 'state' | 'view' | 'light'>) => `${state}, ${view}, ${light}`
