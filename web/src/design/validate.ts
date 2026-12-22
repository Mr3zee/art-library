import { isFontFamily } from './fonts.ts'
import { tokenSchema, type Design, type TokenSpec } from './schema.ts'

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
  return problems
}

export function parseDesign(design: unknown): Design {
  const problems = findDesignProblems(design)
  if (problems.length > 0) throw new Error(`The design is not valid:\n${problems.join('\n')}`)
  return design as Design
}

function findProblem(spec: TokenSpec, value: unknown): string | null {
  switch (spec.type) {
    case 'color':
      return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
        ? null
        : 'must be a color such as #a1b2c3.'
    case 'number':
      return isInRange(value, spec.min, spec.max)
        ? null
        : `must be a number from ${String(spec.min)} to ${String(spec.max)}.`
    case 'font':
      return isFontFamily(value) ? null : 'must be a font of the app.'
    case 'easing':
      return isEasing(value) ? null : 'must be four numbers of a cubic Bezier curve.'
    case 'spring':
      return isRecord(value) &&
        isInRange(value['duration'], 0.05, spec.maxDuration) &&
        isInRange(value['bounce'], 0, spec.maxBounce)
        ? null
        : `must have a duration from 0.05 to ${String(spec.maxDuration)} and a bounce from 0 to ${String(spec.maxBounce)}.`
  }
}

/** The time can't go back, so the first and the third number are from 0 to 1. */
function isEasing(value: unknown) {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every((number, index) => (index % 2 === 0 ? isInRange(number, 0, 1) : isInRange(number, -1, 2)))
  )
}

function isInRange(value: unknown, min: number, max: number) {
  return typeof value === 'number' && value >= min && value <= max
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
