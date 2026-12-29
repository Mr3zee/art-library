import type { RuleView } from 'art-library-client'
import { useState } from 'react'
import { nextRuleLines, type RuleLine } from './ruleLines.ts'

export type { RuleLine }

/** The lines of a list. A line that leaves the list stays until its motion ends. @returns the lines, and what the end of the motion calls */
export function useRuleLines(rules: readonly Pick<RuleView, 'id' | 'pattern'>[]): readonly [readonly RuleLine[], (id: string) => void] {
  const [known, setKnown] = useState({ rules, lines: rules.map(({ id, pattern }): RuleLine => ({ id, pattern, state: 'still' })) })
  const lines = known.rules === rules ? known.lines : nextRuleLines(known.lines, rules)
  if (known.rules !== rules) setKnown({ rules, lines })
  return [lines, (id) => { setKnown((now) => ({ ...now, lines: now.lines.filter((line) => line.id !== id || line.state !== 'leaving') })) }]
}
