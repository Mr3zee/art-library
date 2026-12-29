/** One line of a list on the paper. */
export interface RuleLine {
  id: string
  pattern: string
  /** `new`: the pen writes it. `leaving`: the server has it no more, and the paper closes its place. */
  state: 'still' | 'new' | 'leaving'
}

/** The lines after an answer of the server. A line that is gone keeps its place until its motion ends, and a new one comes after the others. */
export function nextRuleLines(before: readonly RuleLine[], rules: readonly { id: string; pattern: string }[]): RuleLine[] {
  const isThere = (id: string) => rules.some((rule) => rule.id === id)
  return [
    ...before.map((line): RuleLine => (isThere(line.id) ? (line.state === 'leaving' ? { ...line, state: 'still' } : line) : { ...line, state: 'leaving' })),
    ...rules.filter(({ id }) => !before.some((line) => line.id === id)).map(({ id, pattern }): RuleLine => ({ id, pattern, state: 'new' })),
  ]
}
