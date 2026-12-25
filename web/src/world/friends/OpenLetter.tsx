import type { ComponentProps } from 'react'
import { useLateScript } from '../lateScript.ts'
import type { LetterPaper } from './BookPages.tsx'
import { bookScript } from './bookScript.ts'

/** The letter that is out of the rack. Its paper has the same script as the pages of the address book. */
export function OpenLetter(props: ComponentProps<typeof LetterPaper>) {
  const script = useLateScript(bookScript)
  const { held } = props.letters
  if (script.phase !== 'ready' || !held || held.phase === 'rising') return null
  return <script.module.LetterPaper key={held.letter.id} {...props} />
}
