import { useCallback, useRef, useState } from 'react'
import { tokens } from '../../../design/design.ts'
import { playSound } from '../../../sound/player.ts'
import type { Engine } from '../../Engine.ts'
import type { Materials } from '../../materials/materials.ts'
import { PaperLayer } from '../../papers/PaperLayer.tsx'
import { createPaperSheet } from '../../papers/Sheet3D.ts'
import { fromHand, SLIP_Z } from '../../papers/slipRect.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import { onlyOnce } from '../papers/onlyOnce.ts'
import { placeBoxStrip } from './boxPapersPlace.ts'
import { copiedWord, copyWord, outsideText, putAwayWord, selectText, stripEntries, stripHead, stripLabel, testStatus } from './boxWords.ts'
import type { SignalBoxControls } from './useSignalBox.ts'

const UNIT = tokens['size.slip-grain']

/** The printed strip of the last test in the hand: the position of the lever, each lamp that isn't green, and a command for another network. */
export function BoxStrip({ engine, side, box, screen, announce }: { engine: Engine | null; side: KeeperSide | null; box: SignalBoxControls; screen: { width: number; height: number }; announce: (text: string) => void }) {
  const { view, mode, isStripOpen, setStripOpen } = box
  const [test, setTest] = useState(view.test)
  // The strip keeps its words until it is gone.
  if (view.test.hasReport && view.test !== test) setTest(view.test)
  const command = useRef<HTMLElement>(null)
  const [isCopied, setIsCopied] = useState(false)
  const entries = stripEntries(test.lamps, test.unknownResults)
  const rect = placeBoxStrip(screen, [...entries.map(({ text }) => text), test.outsideCommand ?? ''], tokens['size.slip-note'])
  const { width, height } = rect
  const depth = () => side?.depthBeforeNear ?? SLIP_Z
  const build = useCallback((materials: Materials) => createPaperSheet(materials, width / UNIT, height / UNIT), [width, height])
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
    <PaperLayer engine={engine} className="slip box-strip" isOpen={isStripOpen} rect={rect} unit={UNIT} z={SLIP_Z} depth={depth} home={() => ({ ...fromHand(rect)(), z: depth() })} build={build} onGone={() => { setIsCopied(false) }}>
      <div className="box-strip-words" role="group" aria-label={stripLabel()} onKeyDown={onlyOnce}>
        <div className="box-strip-list" tabIndex={-1}>
          <p>{stripHead(mode)}</p>
          <p>{testStatus(test.lamps)}</p>
          <dl>
            {entries.map(({ name, flap, text }, index) => <div key={index}><dt>{name}<span>{flap}</span></dt><dd>{text}</dd></div>)}
          </dl>
          {test.outsideCommand != null && <><p>{outsideText()}</p><code ref={command}>{test.outsideCommand}</code></>}
        </div>
        <div className="slip-actions">
          {test.outsideCommand != null && <button type="button" className="paper-word" onClick={() => { void onCopy() }}>{isCopied ? copiedWord() : copyWord()}</button>}
          <button type="button" className="paper-word" data-quiet autoFocus onClick={() => { setStripOpen(false) }}>{putAwayWord()}</button>
        </div>
      </div>
    </PaperLayer>
  )
}
