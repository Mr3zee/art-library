/**
 * A message after the build. The build makes it from the ICU syntax of the catalog, so the browser needs no parser:
 *
 * - `'Leave it'` is a text without parameters.
 * - `['name']` is a parameter that is a text, and `['count', 'number']` is a number in the form of the region.
 * - `['count', 'plural', { one: …, other: … }]` and `['kind', 'select', { … }]` choose one of their patterns.
 */
export type Part = string | readonly [name: string] | readonly [name: string, kind: 'number'] | readonly [name: string, kind: 'plural' | 'select', options: Readonly<Record<string, Pattern>>]
export type Pattern = string | readonly Part[]

export type Values = Readonly<Record<string, string | number>>

/** What depends on the language and the region. */
export interface Rules {
  number: (value: number) => string
  /** `one`, `other`, and in some languages `zero`, `two`, `few`, or `many`. */
  plural: (value: number) => string
}

const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/

/** A name from right to left must not turn the words around it (U+2068 and U+2069). */
const isolate = (text: string) => (RIGHT_TO_LEFT.test(text) ? `\u2068${text}\u2069` : text)

export function formatPattern(pattern: Pattern, values: Values, rules: Rules): string {
  if (typeof pattern === 'string') return pattern
  return pattern.map((part) => formatPart(part, values, rules)).join('')
}

function formatPart(part: Part, values: Values, rules: Rules): string {
  if (typeof part === 'string') return part
  const value = values[part[0]] ?? ''
  if (part.length === 1) return isolate(String(value))
  if (part.length === 2) return rules.number(Number(value))
  const [, kind, options] = part
  const name = String(value)
  const chosen = kind === 'select' ? (Object.hasOwn(options, name) ? options[name] : undefined) : (options[`=${name}`] ?? options[rules.plural(Number(value))])
  return formatPattern(chosen ?? options['other'] ?? '', values, rules)
}
