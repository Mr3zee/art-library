import type { BookView, OpenBookViewModel } from 'art-library-client'
import { useEffect, useRef, useState } from 'react'
import { playSound } from '../../sound/player.ts'
import { formatName } from '../books/text.ts'

const FORMATS = ['PAPER', 'EBOOK', 'AUDIOBOOK']

interface FormatStampProps {
  book: BookView
  model: OpenBookViewModel
  isOpen: boolean
  onOpen: (isOpen: boolean) => void
  onStamp: (element: HTMLElement) => void
}

/** The format as a rubber stamp on the title page. A press shows the other stamps as pale prints. */
export function FormatStamp({ book: { format }, model, isOpen, onOpen, onStamp }: FormatStampProps) {
  const root = useRef<HTMLDivElement>(null)
  const [landing, setLanding] = useState<string | null>(null)
  const wasOpen = useRef(isOpen)
  useEffect(() => {
    if (wasOpen.current === isOpen) return
    wasOpen.current = isOpen
    const { activeElement } = document
    if (!isOpen && activeElement !== document.body && !root.current?.contains(activeElement)) return
    root.current?.querySelector<HTMLElement>(isOpen ? '[aria-pressed="true"], [aria-pressed]' : 'button')?.focus({ preventScroll: true })
  }, [isOpen])
  const choose = (value: string, element: HTMLElement) => {
    if (value === format) {
      playSound('paper')
      setLanding(null)
      model.setFormat(null)
    } else {
      setLanding(value)
      model.setFormat(value)
      onStamp(element)
    }
    onOpen(false)
  }
  return (
    <div ref={root} className="page-format" role="group" aria-label="Format" data-open={isOpen}>
      {FORMATS.map((value) => {
        const isSet = value === format
        // A closed row has only the print of the book, or a hint for the first stamp.
        return (
          <button
            key={value}
            type="button"
            className="page-stamp"
            aria-pressed={isOpen ? isSet : undefined}
            aria-label={isOpen ? formatName(value) : `Format: ${formatName(value)}`}
            data-set={isSet}
            data-landing={value === landing}
            hidden={!isOpen && !isSet}
            onClick={(event) => {
              if (isOpen) choose(value, event.currentTarget)
              else onOpen(true)
            }}
          >
            {formatName(value)}
          </button>
        )
      })}
      {!isOpen && !format && (
        <button type="button" className="page-hint" onClick={() => { onOpen(true) }}>
          Stamp the format
        </button>
      )}
    </div>
  )
}
