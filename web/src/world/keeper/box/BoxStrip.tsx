import type { DomainStepsView, SelfTestView } from 'art-library-client'
import { useRef, useState } from 'react'
import { tokens } from '../../../design/design.ts'
import { playSound } from '../../../sound/player.ts'
import type { Engine } from '../../Engine.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import { BoxPaper } from './BoxPaper.tsx'
import { placeBoxStrip } from './boxPapersPlace.ts'
import { copiedWord, copyWord, outsideText, selectText, stripEntries, stripHead, stripLabel, testStatus } from './boxWords.ts'
import { doneSpoken, stepLines, stepsNote, stepsTitle } from './listWords.ts'
import type { SignalBoxControls } from './useSignalBox.ts'

/**
 * The printed strip in the hand. After a test, it has the position of the lever, each lamp that isn't green, and a command for another network. For a new
 * domain, it also has the steps that are left, and before the first test it has only them.
 */
export function BoxStrip({ engine, side, box, screen, announce }: { engine: Engine | null; side: KeeperSide | null; box: SignalBoxControls; screen: { width: number; height: number }; announce: (text: string) => void }) {
  const { view, mode, steps, paper, putBack } = box
  const isOpen = paper === 'STRIP'
  const [{ test, left }, setPrint] = useState<{ test: SelfTestView; left: DomainStepsView | null }>({ test: view.test, left: steps })
  // The strip keeps its words until it is gone.
  if (isOpen && (view.test !== test || steps !== left)) setPrint({ test: view.test, left: steps })
  const command = useRef<HTMLElement>(null)
  const [isCopied, setIsCopied] = useState(false)
  const entries = stripEntries(test.lamps, test.unknownResults)
  const lines = left ? stepLines(left) : []
  const texts = [...(test.hasReport ? [...entries.map(({ text }) => text), test.outsideCommand ?? ''] : []), ...(left ? [stepsNote(), ...lines.map(({ text }) => text)] : [])]
  const rect = placeBoxStrip(screen, texts, tokens['size.slip-note'])
  const next = lines.findIndex(({ isDone }) => !isDone)
  const onCopy = async () => {
    try {
      // Without HTTPS, a browser has no clipboard.
      await navigator.clipboard.writeText(test.outsideCommand ?? '')
      playSound('stamp')
      setIsCopied(true)
      announce(copiedWord())
    } catch {
      if (command.current) window.getSelection()?.selectAllChildren(command.current)
      announce(selectText())
    }
  }
  return (
    <BoxPaper
      engine={engine} side={side} isOpen={isOpen} rect={rect} label={test.hasReport ? stripLabel() : stepsTitle()} onPutBack={putBack} onGone={() => { setIsCopied(false) }}
      ways={test.outsideCommand != null && <button type="button" className="paper-word" onClick={() => { void onCopy() }}>{isCopied ? copiedWord() : copyWord()}</button>}
    >
      {test.hasReport && (
        <>
          <p>{stripHead(mode)}</p>
          <p>{testStatus(test.lamps)}</p>
          <dl>
            {entries.map(({ name, flap, text }, index) => <div key={index}><dt>{name}<span>{flap}</span></dt><dd>{text}</dd></div>)}
          </dl>
          {test.outsideCommand != null && <><p>{outsideText()}</p><code ref={command}>{test.outsideCommand}</code></>}
        </>
      )}
      {left && (
        <>
          <h3>{stepsTitle()}</h3>
          <ol className="box-steps">
            {lines.map(({ text, isDone }, index) => (
              <li key={text} data-done={isDone} aria-current={index === next ? 'step' : undefined}>
                <Mark isDone={isDone} isNext={index === next} />
                {isDone ? <span aria-label={doneSpoken(text)} role="img">{text}</span> : text}
              </li>
            ))}
          </ol>
          <p className="box-note">{stepsNote()}</p>
        </>
      )}
    </BoxPaper>
  )
}

/** A tick of the pen at a step that is done, and an arrow at the next one. */
function Mark({ isDone, isNext }: { isDone: boolean; isNext: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      {isDone ? <path d="M2.2 8.6C3.6 9.4 5 11.2 6 13.4 7.6 8.8 10.4 4.8 14.2 2.2" /> : isNext && <path d="M1.8 8.4C5.4 7.8 9.4 8.2 13.8 8M9.8 4.4C11 6 12.4 7.2 14 8 12.4 9 11.2 10.2 10.2 11.9" />}
    </svg>
  )
}
