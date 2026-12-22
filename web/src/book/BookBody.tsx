import type { BookView } from 'art-library-client'
import { motion, useMotionTemplate, useMotionValue, type MotionValue } from 'motion/react'
import { memo, useState, type ReactNode } from 'react'
import { tokens } from '../design/design.ts'
import { fontFamilies } from '../design/fonts.ts'
import { useFontVersion } from '../design/useFontVersion.ts'
import { layOutSpine } from './spineLayout.ts'
import { bookStyle, cssVariable, isGilded, mm, ribbonColor } from './style.ts'
import { surnames } from './text.ts'
import './book.css'

interface BookBodyProps {
  book: BookView
  /** Loads the image of the cover. A book between its neighbors doesn't need it. */
  showsCover?: boolean
  /** The visible part of the sides, from 0 to 1. The neighbors hide the sides of a book on a shelf. */
  depth?: MotionValue<number>
  /** The covers that are visible. The neighbors on a board hide most of them, and each one costs a layer. */
  sides?: Sides
}

export type Sides = 'none' | 'front' | 'back' | 'both'

/** The box of a closed book. Its origin is the lower left corner of the spine. */
export const BookBody = memo(function BookBody({ book, showsCover = false, depth, sides = 'both' }: BookBodyProps) {
  const full = useMotionValue(1)
  const transform = useMotionTemplate`scaleZ(${depth ?? full})`
  return (
    <motion.div className="book" data-binding={book.binding} data-foil={isGilded(book)} style={{ ...bookStyle(book), transform }}>
      {sides !== 'none' && sides !== 'front' && <div className="book-side book-side-back" />}
      {sides !== 'none' && sides !== 'back' && (
        <div className="book-side book-side-front">
          <Cover book={book} showsImage={showsCover} />
        </div>
      )}
      <div className="book-top" />
      <Spine book={book} />
      <RibbonBookmark book={book} />
    </motion.div>
  )
})

export const Spine = memo(function Spine({ book }: { book: BookView }) {
  const layout = layOutSpine(book, tokens)
  // The text has another width after a font arrives.
  useFontVersion()
  const rating = book.reads[0]?.rating
  const title = (
    <span
      className="spine-title"
      dir="auto"
      style={{
        fontSize: mm(layout.title.size),
        WebkitLineClamp: layout.isHorizontal ? 'none' : layout.title.lines,
      }}
      data-lines={layout.title.lines}
    >
      {book.title}
    </span>
  )
  const author = layout.author && (
    <span className="spine-author" dir="auto" style={{ fontSize: mm(layout.author.size) }}>
      {layout.author.text}
    </span>
  )
  return (
    <div className="spine" aria-hidden>
      {book.ornament !== 'NONE' && <div className="spine-ornament" data-ornament={book.ornament} />}
      <div
        className="spine-text"
        data-direction={layout.isHorizontal ? 'across' : 'down'}
        data-uppercase={layout.isUppercase}
        style={{
          top: mm(layout.top),
          bottom: mm(layout.bottom),
          fontFamily: `"${layout.font}", ${fontFamilies[layout.font]}`,
        }}
      >
        {book.authorFirst ? author : title}
        {book.authorFirst ? title : author}
      </div>
      {rating && (
        <div className="sticker">
          <b>{rating}</b>
        </div>
      )}
      <div className="spine-wear" />
      <div className="spine-shade" />
    </div>
  )
})

/** The ribbon hangs over the head of the spine. An unread book shows only a short undyed end. */
function RibbonBookmark({ book }: { book: BookView }) {
  if (!book.ribbon) return null
  return (
    <div
      className="ribbon"
      aria-hidden
      data-short={book.ribbon.status === 'UNREAD'}
      style={cssVariable('--ribbon', ribbonColor(book.ribbon))}
    />
  )
}

/** The generated cover is always there. The image appears over it when it is ready. */
export function Cover({ book, showsImage }: { book: BookView; showsImage: boolean }): ReactNode {
  const [isReady, setIsReady] = useState(false)
  return (
    <div className="cover">
      {showsImage && (
        <div className="cover-print" data-typeface={book.typeface}>
          <span className="cover-title">{book.title}</span>
          <span className="cover-author">{surnames(book.authors)}</span>
        </div>
      )}
      {showsImage && book.coverUrl && (
        <img
          className="cover-image"
          src={book.coverUrl}
          alt=""
          draggable={false}
          data-ready={isReady}
          onLoad={(event) => {
            // Open Library sends an image of one pixel for a missing cover.
            setIsReady(event.currentTarget.naturalWidth > 20)
          }}
        />
      )}
      <div className="cover-shade" />
    </div>
  )
}
