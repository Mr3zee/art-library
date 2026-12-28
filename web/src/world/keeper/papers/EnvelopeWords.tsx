import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { playSound } from '../../../sound/player.ts'
import { copiedWord, copyWord, envelopeText, envelopeWord, linkSpoken, notCopiedText, onceText, putBackWord, replacesText, sealWord, selectText, sendText, writeLinkWord } from '../words.ts'
import type { SheetWords } from './sheetWords.ts'

interface BlankWordsProps {
  user: string
  replacesLink: boolean
  isBusy: boolean
  onWrite: () => void
  onPutBack: () => void
}

/** The sheet before a link exists. */
export function BlankWords({ user, replacesLink, isBusy, onWrite, onPutBack }: BlankWordsProps) {
  return (
    <>
      <h2>{envelopeWord()}</h2>
      <p>{envelopeText(user)}</p>
      {replacesLink && <p>{replacesText()}</p>}
      <div className="envelope-ways">
        <button type="button" className="paper-word" aria-disabled={isBusy} onClick={() => { if (!isBusy) onWrite() }}>{writeLinkWord()}</button>
        <button type="button" className="paper-word" data-quiet aria-disabled={isBusy} onClick={() => { if (!isBusy) onPutBack() }}>{putBackWord()}</button>
      </div>
    </>
  )
}

interface LinkWordsProps {
  /** The complete link, or `null` after the sheet is closed. The other words stay on the sheet until it is in its envelope. */
  link: string | null
  words: SheetWords
  announce: (text: string) => void
  onCopied: () => void
  onSeal: () => void
}

/** The sheet with the link. Only this component shows it, and the complete link is only in its text field. */
export function LinkWords({ link, words: { short, expiresAtMillis, isCopied, isCloseRefused }, announce, onCopied, onSeal }: LinkWordsProps) {
  const [isRefused, setIsRefused] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  // The link is a secret, so it isn't in the markup of the page.
  useLayoutEffect(() => {
    if (!isRefused || !field.current || link === null) return
    field.current.value = link
    field.current.focus({ preventScroll: true })
    field.current.select()
  }, [isRefused, link])
  const onCopy = async () => {
    if (link === null) return
    try {
      // Without HTTPS, a browser has no clipboard.
      await navigator.clipboard.writeText(link)
      playSound('stamp')
      announce(copiedWord())
      onCopied()
    } catch {
      setIsRefused(true)
      announce(selectText())
    }
  }
  return (
    <>
      <h2>{envelopeWord()}</h2>
      <p className="envelope-link">{short}</p>
      <p>{onceText(expiresAtMillis)}</p>
      {link !== null && isRefused && !isCopied && (
        <>
          <p>{selectText()}</p>
          <textarea ref={field} className="friend-complete" readOnly rows={3} aria-label={linkSpoken()} spellCheck={false} onCopy={onCopied} />
        </>
      )}
      {isCopied && <p><span className="friend-print">{copiedWord()}</span></p>}
      {isCopied && <p>{sendText()}</p>}
      {isCloseRefused && <p role="alert">{notCopiedText()}</p>}
      <div className="envelope-ways">
        <button type="button" className="paper-word" onClick={() => { void onCopy() }}>{copyWord()}</button>
        <button type="button" className="paper-word" data-quiet onClick={(event) => { if (isFirst(event)) onSeal() }}>{sealWord()}</button>
      </div>
    </>
  )
}

/** The second click of a double click doesn't close the sheet without a copy. */
const isFirst = ({ detail }: MouseEvent) => detail <= 1

const nothing = () => undefined

/** The most words that a sheet can have. The envelope never changes its size, so it is measured with them. */
export function LongestWords({ user }: { user: string }) {
  return (
    <>
      <div className="envelope-sheet"><BlankWords user={user} replacesLink isBusy={false} onWrite={nothing} onPutBack={nothing} /></div>
      <div className="envelope-sheet">
        <h2>{envelopeWord()}</h2>
        <p className="envelope-link">{'\u2026'}</p>
        <p>{onceText(0)}</p>
        <p>{selectText()}</p>
        <textarea className="friend-complete" readOnly rows={3} tabIndex={-1} />
        <p>{notCopiedText()}</p>
        <div className="envelope-ways"><span className="paper-word">{copyWord()}</span></div>
      </div>
    </>
  )
}
