import { contrastOf, luminance, READABLE_CONTRAST } from './contrast.ts'
import { isFontFamily } from './fonts.ts'
import { tokenSchema, type Design, type TokenName, type TokenSpec } from './schema.ts'

/** Returns the problems of a design from an untrusted source. The list is empty for a valid design. */
export function findDesignProblems(design: unknown): string[] {
  if (!isRecord(design)) return ['The design is not an object.']
  const problems: string[] = []
  if (typeof design['name'] !== 'string' || design['name'].trim() === '') {
    problems.push('The design has no name.')
  }
  const tokens = design['tokens']
  if (!isRecord(tokens)) return [...problems, 'The design has no tokens.']

  for (const [name, spec] of Object.entries(tokenSchema)) {
    if (!Object.hasOwn(tokens, name)) problems.push(`${name} is missing.`)
    else {
      const problem = findProblem(spec, tokens[name])
      if (problem) problems.push(`${name} ${problem}`)
    }
  }
  for (const name of Object.keys(tokens)) {
    if (!Object.hasOwn(tokenSchema, name)) problems.push(`${name} is not a token.`)
  }
  const day = tokens['light.day-page']
  for (const [ink, paper] of READABLE_PAIRS) {
    const [first, second] = [tokens[ink], tokens[paper]]
    if (isColor(first) && isColor(second) && typeof day === 'number' && contrastOf(luminance(first), luminance(second) * day - LOST_LIGHT) < READABLE_CONTRAST) {
      problems.push(`${ink} must have a contrast of at least ${String(READABLE_CONTRAST)} on ${paper} in the light of the lamp.`)
    }
  }
  const share = tokens['light.night-page']
  for (const [ink, paper] of NIGHT_PAIRS) {
    const [first, second] = [tokens[ink], tokens[paper]]
    if (isColor(first) && isColor(second) && typeof share === 'number' && contrastOf(luminance(first), luminance(second) * share) < READABLE_CONTRAST) {
      problems.push(`${ink} must have a contrast of at least ${String(READABLE_CONTRAST)} on ${paper} with the lamp off.`)
    }
  }
  return problems
}

/** The tone mapping of the canvas takes this away from the light of a pale color. */
const LOST_LIGHT = 0.04

/** The texts that a reader needs, on their papers. */
const READABLE_PAIRS: readonly (readonly [TokenName, TokenName])[] = [
  ['color.ink.print', 'color.paper.light'],
  ['color.ink.print', 'color.paper.base'],
  ['color.ink.print', 'color.paper.card'],
  ['color.ink.pen', 'color.paper.base'],
  ['color.ink.pen', 'color.paper.card'],
  ['color.ink.pen', 'color.paper.slip'],
  ['color.ink.pencil', 'color.paper.base'],
  ['color.ink.pencil', 'color.paper.card'],
  ['color.ink.pencil', 'color.paper.slip'],
  ['color.ink.pen', 'color.paper.note'],
  ['color.ink.pencil', 'color.paper.note'],
  ['color.ink.stamp', 'color.paper.note'],
  ['color.ink.stamp', 'color.paper.light'],
  ['color.ink.stamp', 'color.paper.card'],
  ['color.ink.stamp', 'color.paper.slip'],
  ['color.ink.faded', 'color.paper.light'],
  ['color.ink.faded', 'color.paper.card'],
]

/** The papers in front of the reader. */
const READING_PAPERS = ['color.paper.light', 'color.paper.card', 'color.paper.slip', 'color.paper.note', 'color.paper.base'] as const
const NIGHT_INKS = ['color.night-ink.print', 'color.night-ink.faded', 'color.night-ink.pen', 'color.night-ink.stamp', 'color.night-ink.pencil'] as const
const NIGHT_PAIRS = NIGHT_INKS.flatMap((ink) => READING_PAPERS.map((paper) => [ink, paper] as const))

export function parseDesign(design: unknown): Design {
  const problems = findDesignProblems(design)
  if (problems.length > 0) throw new Error(`The design is not valid:\n${problems.join('\n')}`)
  return design as Design
}

function findProblem(spec: TokenSpec, value: unknown): string | null {
  switch (spec.type) {
    case 'color':
      if (!isColor(value)) return 'must be a color such as #a1b2c3.'
      return luminance(value) >= (spec.minLuminance ?? 0) ? null : `must have a luminance of at least ${String(spec.minLuminance)}.`
    case 'number':
      return isInRange(value, spec.min, spec.max)
        ? null
        : `must be a number from ${String(spec.min)} to ${String(spec.max)}.`
    case 'font':
      return isFontFamily(value) ? null : 'must be a font of the app.'
    case 'spring':
      return isRecord(value) &&
        isInRange(value['duration'], 0.05, spec.maxDuration) &&
        isInRange(value['bounce'], 0, spec.maxBounce)
        ? null
        : `must have a duration from 0.05 to ${String(spec.maxDuration)} and a bounce from 0 to ${String(spec.maxBounce)}.`
  }
}

function isInRange(value: unknown, min: number, max: number) {
  return typeof value === 'number' && value >= min && value <= max
}

function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
