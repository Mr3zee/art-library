import { surnames } from '../books/text.ts'
import { CardLines } from './CardLines.tsx'
import type { CardModel, CardState } from './cardKind.ts'
import type { CrossedLines } from './crossedLines.ts'
import type { RatingStamp } from './RatingStamp.ts'

interface LibraryCardProps {
  card: CardState
  model: CardModel
  stamp: RatingStamp
  crossed: CrossedLines
}

/** The library card of a book: its author, its title, and its lines. */
export function LibraryCard({ card, model, stamp, crossed }: LibraryCardProps) {
  const { item: { authors, title } } = card
  return (
    <>
      <header>
        <span dir="auto">{surnames(authors) || 'Unknown author'}</span>
        <strong dir="auto">{title}</strong>
      </header>
      <CardLines card={card} model={model} stamp={stamp} crossed={crossed} />
    </>
  )
}
