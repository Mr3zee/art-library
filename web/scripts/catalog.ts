import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser'
import type { Part, Pattern } from '../src/texts/pattern.ts'

/** The type of a parameter: a text, a number, or the choices of a `select`. */
export type ParameterType = 'string' | 'number' | readonly string[]

export interface Message {
  name: string
  text: string
  note: string
  pattern: Pattern
  parameters: ReadonlyMap<string, ParameterType>
}

const PARAMETER = /^[a-z][A-Za-z0-9]*$/

/** Reads one JSON file of `shared/messages`: a name and a text on each line. */
export function readTexts(json: string, file: string, names: RegExp): Map<string, string> {
  const texts = new Map<string, string>()
  // `JSON.parse` keeps only the last one of two equal names, for example after a merge.
  const seen = new Set<string>()
  for (const [, name = ''] of json.matchAll(/^\s*"([^"]+)"\s*:/gm)) {
    if (seen.has(name)) throw new Error(`${file}: "${name}" is there twice.`)
    seen.add(name)
  }
  for (const [name, text] of Object.entries(JSON.parse(json) as Record<string, unknown>)) {
    if (name === '$schema') continue
    if (!names.test(name)) throw new Error(`${file}: "${name}" isn't a valid name. Use an area and a part, for example "desk.card.title". Only small letters, digits, hyphens, and dots.`)
    if (typeof text !== 'string' || text.trim() === '') throw new Error(`${file}: "${name}" has no text.`)
    texts.set(name, text)
  }
  return texts
}

/**
 * Parses all messages and checks them against their notes.
 *
 * @param language the language of the texts. It decides which plural forms a message needs.
 */
export function readCatalog(texts: ReadonlyMap<string, string>, notes: ReadonlyMap<string, string>, language: string): Message[] {
  const forms = new Intl.PluralRules(language).resolvedOptions().pluralCategories
  for (const name of notes.keys()) if (!texts.has(name)) throw new Error(`notes.json: "${name}" isn't a message of the catalog.`)
  return [...texts].map(([name, text]) => {
    const note = notes.get(name)
    if (!note) throw new Error(`"${name}" has no note in notes.json. Say where the text is, and what each parameter is.`)
    const { pattern, parameters } = readMessage(name, text, forms)
    for (const parameter of parameters.keys()) if (!note.includes(`{${parameter}}`)) throw new Error(`The note of "${name}" doesn't explain {${parameter}}.`)
    return { name, text, note, pattern, parameters }
  })
}

export function readMessage(name: string, text: string, forms: readonly string[]): Pick<Message, 'pattern' | 'parameters'> {
  const fail = (problem: string): never => {
    throw new Error(`"${name}": ${problem}\n  ${text}`)
  }
  const parameters = new Map<string, ParameterType>()
  const add = (parameter: string, type: ParameterType) => {
    if (!PARAMETER.test(parameter)) fail(`{${parameter}} isn't a valid name of a parameter. Use letters and digits, for example {userName}.`)
    const before = parameters.get(parameter)
    if (before !== undefined && String(before) !== String(type)) fail(`{${parameter}} has two types.`)
    parameters.set(parameter, type)
  }

  /** @param plural the parameter that `#` stands for */
  const convert = (elements: readonly MessageFormatElement[], isInside: boolean, plural: string | null): Pattern => {
    const parts = elements.map((element): Part => {
      switch (element.type) {
        case TYPE.literal:
          return element.value
        case TYPE.pound:
          return [plural ?? fail('"#" is only possible in a plural.'), 'number']
        case TYPE.argument:
          add(element.value, 'string')
          return [element.value]
        case TYPE.number:
          if (element.style) return fail(`{${element.value}, number} can't have a style.`)
          add(element.value, 'number')
          return [element.value, 'number']
        case TYPE.plural: {
          if (isInside) return fail('A plural or a select inside of another one isn\'t possible. Write two messages.')
          if (element.pluralType === 'ordinal') return fail('"selectordinal" isn\'t possible.')
          if (element.offset) return fail('An offset isn\'t possible.')
          const names = Object.keys(element.options)
          for (const form of forms) if (!names.includes(form)) fail(`The plural of {${element.value}} has no form "${form}".`)
          for (const form of names) if (!forms.includes(form) && !/^=\d+$/.test(form)) fail(`This language has no plural form "${form}".`)
          add(element.value, 'number')
          return [element.value, 'plural', options(element.options, element.value)]
        }
        case TYPE.select:
          if (isInside) return fail('A plural or a select inside of another one isn\'t possible. Write two messages.')
          add(element.value, Object.keys(element.options))
          return [element.value, 'select', options(element.options, null)]
        case TYPE.date:
        case TYPE.time:
          return fail(`{${element.value}} is a date or a time. Give it to the message as a finished text of \`Formats\`.`)
        case TYPE.tag:
          return fail(`<${element.value}> isn't possible.`)
      }
    })
    return parts.every((part) => typeof part === 'string') ? parts.join('') : parts
  }
  const options = (all: Record<string, { value: MessageFormatElement[] }>, plural: string | null) =>
    Object.fromEntries(Object.entries(all).map(([option, { value }]) => [option, convert(value, true, plural)]))

  let elements: MessageFormatElement[]
  try {
    elements = parse(text)
  } catch (error) {
    return fail(`The syntax is wrong (${error instanceof Error ? error.message : String(error)}).`)
  }
  return { pattern: convert(elements, false, null), parameters }
}

/** Letters with accents that Special Elite, Caveat, and EB Garamond have. `catalog.test.ts` checks it. */
export const ACCENTS: Readonly<Record<string, string>> = {
  A: 'Å', C: 'Ç', D: 'Ð', E: 'É', I: 'Î', L: 'Ł', N: 'Ñ', O: 'Ö', S: 'Š', U: 'Û', Y: 'Ý', Z: 'Ž',
  a: 'å', c: 'ç', d: 'ð', e: 'é', i: 'î', l: 'ł', n: 'ñ', o: 'ö', s: 'š', u: 'û', y: 'ý', z: 'ž',
}
const LONGER = 0.4
const LETTER = /\p{L}/u

/**
 * The text of the test language: `[Ţûŕñ öƒƒ ~~~]`. A text without letters, for example the pattern of a date, stays as it is.
 * The longer end has spaces, so it breaks into lines as words do.
 */
export function toTestLanguage(pattern: Pattern): Pattern {
  if (!hasLetters(pattern)) return pattern
  const fill = Math.max(1, Math.round(lengthOf(pattern) * LONGER) - 3)
  const end = Array.from({ length: fill }, (_, index) => (index % 7 === 6 && index < fill - 1 ? ' ' : '~')).join('')
  const accented = accent(pattern)
  if (typeof accented === 'string') return `[${accented} ${end}]`
  return ['[', ...accented, ` ${end}]`]
}

function accent(pattern: Pattern): Pattern {
  if (typeof pattern === 'string') return Array.from(pattern, (letter) => ACCENTS[letter] ?? letter).join('')
  return pattern.map((part): Part => {
    if (typeof part === 'string') return accent(part) as string
    if (part.length !== 3) return part
    const [name, kind, options] = part
    return [name, kind, Object.fromEntries(Object.entries(options).map(([option, value]) => [option, accent(value)]))]
  })
}

function hasLetters(pattern: Pattern): boolean {
  if (typeof pattern === 'string') return LETTER.test(pattern)
  return pattern.some((part) => (typeof part === 'string' ? LETTER.test(part) : Object.values(part[2] ?? {}).some(hasLetters)))
}

/** The number of characters without the parameters. Only the longest form of a plural counts. */
function lengthOf(pattern: Pattern): number {
  if (typeof pattern === 'string') return pattern.length
  return pattern.reduce((sum, part) => sum + (typeof part === 'string' ? part.length : Math.max(0, ...Object.values(part[2] ?? {}).map(lengthOf))), 0)
}

const HEAD = '// `scripts/messages.ts` makes this file from `shared/messages`. Don\'t change it.\n'

const typeOf = (type: ParameterType) => (typeof type === 'string' ? type : type.map((option) => JSON.stringify(option)).join(' | '))

/** The texts of the keeper's side. Only an administrator needs them, so they load with the script of that side, see `keeperTexts.ts`. */
export const isOfKeeper = ({ name }: Pick<Message, 'name'>): boolean => name.startsWith('keeper.')

/**
 * The types of messages and their patterns. The editor shows the text of a message at its name.
 *
 * @param constant the name of the constant with the patterns
 * @param type the name of the type with the parameters
 */
export function toModule(messages: readonly Message[], constant = 'english', type = 'Messages'): string {
  const comment = (text: string) => text.replaceAll('*/', '*\\/').replace(/\s*\n\s*/g, ' ')
  const types = messages.map(({ name, text, parameters }) => {
    const fields = [...parameters].map(([parameter, type]) => `${parameter}: ${typeOf(type)}`)
    return `  /** ${comment(text)} */\n  ${JSON.stringify(name)}: ${fields.length > 0 ? `{ ${fields.join('; ')} }` : 'null'}\n`
  })
  return `${HEAD}import type { Pattern } from './pattern.ts'\n\nexport interface ${type} {\n${types.join('')}}\n\n${toTable(constant, type, messages.map(({ name, pattern }) => [name, pattern]))}`
}

export function toTestModule(messages: readonly Message[]): string {
  return `${HEAD}import type { Messages } from './english.gen.ts'\nimport type { KeeperMessages } from './keeperEnglish.gen.ts'\nimport type { Pattern } from './pattern.ts'\n\n${toTable('testLanguage', 'Messages & KeeperMessages', messages.map(({ name, pattern }) => [name, toTestLanguage(pattern)]))}`
}

const toTable = (constant: string, type: string, patterns: readonly (readonly [string, Pattern])[]) =>
  `export const ${constant}: Readonly<Record<keyof (${type}), Pattern>> = {\n${patterns.map(([name, pattern]) => `  ${JSON.stringify(name)}: ${JSON.stringify(pattern)},\n`).join('')}}\n`
