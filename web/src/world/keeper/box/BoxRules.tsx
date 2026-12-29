import type { ListChangeView, RuleView } from 'art-library-client'
import { useEffect, useId, useState, type SubmitEvent } from 'react'
import type { Engine } from '../../Engine.ts'
import { PenStrokes } from '../../papers/PenStrokes.tsx'
import type { KeeperSide } from '../KeeperSide.ts'
import { BoxPaper } from './BoxPaper.tsx'
import { placeBoxList } from './boxPapersPlace.ts'
import { formHint, listField, listName, listProblem, LISTS, listText, patternOf, rulesLabel, strikeSpoken, writeWord, type ListName } from './listWords.ts'
import { useRuleLines, type RuleLine } from './useRuleLines.ts'
import type { SignalBoxControls } from './useSignalBox.ts'

interface BoxRulesProps {
  engine: Engine | null
  side: KeeperSide | null
  box: SignalBoxControls
  screen: { width: number; height: number }
  announce: (text: string) => void
}

/** The paper "Block and allow": two lists of libraries, a free line below each one, and a stroke of the pen that takes a line out. */
export function BoxRules({ engine, side, box, screen, announce }: BoxRulesProps) {
  const { view, paper, putBack } = box
  const problem = view.lists.problem && view.lists.failed ? { list: listOf(view.lists.failed, view), text: listProblem(view.lists.problem) } : null
  const text = problem?.text ?? null
  useEffect(() => {
    if (text !== null && paper === 'RULES') announce(text)
  }, [text, paper, announce])
  return (
    <BoxPaper engine={engine} side={side} isOpen={paper === 'RULES'} rect={placeBoxList(screen)} label={rulesLabel()} hasFocus={false} onPutBack={putBack}>
      <h3>{rulesLabel()}</h3>
      <div className="box-lists">
        {LISTS.map((list) => <List key={list} list={list} rules={list === 'BLOCK' ? view.blocked : view.allowed} box={box} problem={problem?.list === list ? problem.text : null} />)}
      </div>
    </BoxPaper>
  )
}

/** The list that a change without success belongs to. */
function listOf({ list, ruleId }: Pick<ListChangeView, 'list' | 'ruleId'>, { allowed }: { allowed: readonly RuleView[] }): ListName {
  return list === 'ALLOW' || allowed.some(({ id }) => id === ruleId) ? 'ALLOW' : 'BLOCK'
}

function List({ list, rules, box, problem }: { list: ListName; rules: readonly RuleView[]; box: SignalBoxControls; problem: string | null }) {
  const { running } = box.view.lists
  const [lines, forget] = useRuleLines(rules)
  const [text, setText] = useState('')
  const [sent, setSent] = useState<string | null>(null)
  // The line is in the list now, so the free line is empty again.
  if (sent !== null && rules.some(({ pattern }) => pattern === sent)) {
    setSent(null)
    if (patternOf(text) === sent) setText('')
  }
  const noteId = useId()
  const write = (event: SubmitEvent) => {
    event.preventDefault()
    const pattern = patternOf(text)
    if (pattern === '' || running != null) return
    setSent(pattern)
    box.addRule(list, pattern)
  }
  return (
    <section aria-label={listName(list)}>
      <h4>{listName(list)}</h4>
      <p>{listText(list)}</p>
      <ul>
        {lines.map((line) => <Line key={line.id} line={line} isRunning={running?.ruleId === line.id} isOff={running != null} onStrike={() => { box.removeRule(line.id) }} onGone={() => { forget(line.id) }} />)}
      </ul>
      <form onSubmit={write}>
        <input
          type="text"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          inputMode="url"
          enterKeyHint="done"
          autoFocus={list === 'BLOCK'}
          aria-label={listField(list)}
          aria-describedby={noteId}
          aria-invalid={problem !== null}
          value={text}
          onChange={({ target }) => {
            setText(target.value)
            if (problem !== null) box.putListProblemAway()
          }}
        />
        <button type="submit" className="paper-word" aria-disabled={running != null}>{writeWord()}</button>
      </form>
      <p id={noteId} className="box-note" data-problem={problem !== null}>{problem ?? formHint()}</p>
    </section>
  )
}

function Line({ line: { pattern, state }, isRunning, isOff, onStrike, onGone }: { line: RuleLine; isRunning: boolean; isOff: boolean; onStrike: () => void; onGone: () => void }) {
  const isLeaving = state === 'leaving'
  const isStruck = isRunning || isLeaving
  /** After a stroke that the server refused, the ink lifts again. */
  const [wasStruck, setWasStruck] = useState(false)
  if (isStruck && !wasStruck) setWasStruck(true)
  return (
    <li className="box-rule" data-state={state} data-struck={isStruck} aria-hidden={isLeaving} inert={isLeaving} onAnimationEnd={({ animationName }) => { if (animationName === 'rule-closes') onGone() }}>
      <div>
        <button type="button" aria-label={strikeSpoken(pattern)} aria-disabled={isOff} onClick={() => { if (!isOff) onStrike() }}>
          {pattern}
          {wasStruck && <PenStrokes />}
        </button>
      </div>
    </li>
  )
}
