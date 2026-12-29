import { useRef, useState } from 'react'
import { playSound } from '../../../sound/player.ts'
import type { Engine } from '../../Engine.ts'
import { BoxPaper } from '../box/BoxPaper.tsx'
import { copiedWord, copyWord } from '../box/boxWords.ts'
import type { KeeperSide } from '../KeeperSide.ts'
import { placeDocument } from './cabinetPapersPlace.ts'
import { documentSelect, documentText, documentTitle } from './cabinetWords.ts'
import type { KeyCabinetControls } from './useKeyCabinet.ts'

/** The public document of the library in the hand. The hand takes the folded sheet out of the door and up, and it comes back open from there. */
export function DocumentInHand({ engine, side, cabinet, screen, announce }: { engine: Engine | null; side: KeeperSide | null; cabinet: KeyCabinetControls; screen: { width: number; height: number }; announce: (text: string) => void }) {
  const { isReading, view, putBack } = cabinet
  const now = view.key?.document ?? ''
  // The paper keeps its words until it is gone.
  const [text, setText] = useState(now)
  if (isReading && now !== text) setText(now)
  const words = useRef<HTMLElement>(null)
  const [isCopied, setIsCopied] = useState(false)
  const onCopy = async () => {
    try {
      // Without HTTPS, a browser has no clipboard.
      await navigator.clipboard.writeText(text)
      playSound('stamp')
      setIsCopied(true)
      announce(copiedWord())
    } catch {
      if (words.current) window.getSelection()?.selectAllChildren(words.current)
      announce(documentSelect())
    }
  }
  return (
    <BoxPaper
      engine={engine} side={side} isOpen={isReading} rect={placeDocument(screen)} label={documentTitle()} isFromAbove onPutBack={putBack} onGone={() => { setIsCopied(false) }}
      ways={<button type="button" className="paper-word" onClick={() => { void onCopy() }}>{isCopied ? copiedWord() : copyWord()}</button>}
    >
      <h3>{documentTitle()}</h3>
      <p>{documentText()}</p>
      <code ref={words}>{text}</code>
    </BoxPaper>
  )
}
