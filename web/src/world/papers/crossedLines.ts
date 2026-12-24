import type { OpenBookViewModel } from 'art-library-client'
import type { CrossedLineProps } from './CrossedLine.tsx'
import type { Line } from './lines.ts'
import type { Rubbing } from './useRubbing.ts'
import type { Writing } from './writing.ts'

/** The crossed-out lines of the card or of the private note. Only one line of the book is open at a time. */
export interface CrossedLines {
  /** The key of the open line. */
  openKey: string | null
  /** The place of the line is closed. */
  onGone: (key: string) => void
  props: (line: Line<Writing>, model: OpenBookViewModel, lines: readonly Line<Writing>[], follow: (key: string) => void) => Omit<CrossedLineProps, 'isHidden' | 'onCrossed' | 'onGone'>
}

/** @param rubbingId the line after the first press on "Rub it out" */
export function createCrossedLines(openKey: string | null, rubbingId: string | null, rubbing: Rubbing, onOpen: (key: string | null) => void): CrossedLines {
  return {
    openKey,
    onGone: (key) => {
      if (openKey === key) onOpen(null)
    },
    props: (line, model, lines, follow) => {
      const { id } = line.read
      const isOpen = openKey === line.key
      const isArmed = isOpen && rubbingId === id
      return {
        line,
        isOpen,
        isArmed,
        rubbing,
        onToggle: () => {
          model.leaveLine()
          onOpen(isOpen ? null : line.key)
        },
        onWriteAgain: () => {
          follow(line.key)
          onOpen(null)
          model.writeAgain(id)
        },
        onRubOut: () => {
          if (isArmed) {
            const rest = lines.filter(({ key, state }) => state !== 'leaving' && key !== line.key)
            const index = lines.indexOf(line)
            follow((rest.find((each) => lines.indexOf(each) > index) ?? rest.at(-1))?.key ?? '')
          }
          model.rubOut(id)
        },
        onLeave: () => {
          model.leaveLine()
        },
      }
    },
  }
}
