import type { BookView } from 'art-library-client'
import { useLayoutEffect, useRef, useState } from 'react'
import { tokens } from '../../design/design.ts'
import { hash } from '../../design/noise.ts'
import { drawTitle } from '../books/drawTitle.ts'
import { colorsOfBook } from '../books/paintSpine.ts'

/** The place on the card, in CSS pixels. */
const MOST = { width: 94, height: 136 }
/** Sharp also on a screen with two pixels for each CSS pixel. */
const SHARP = 2

/** The cover of the book, glued to the card. It has the cloth and the title of the book in the room, until its picture is there. */
export function CoverPrint({ book }: { book: BookView }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [isLoaded, setIsLoaded] = useState(false)
  const scale = Math.min(MOST.width / book.widthMm, MOST.height / book.heightMm)
  const [width, height] = [Math.round(book.widthMm * scale), Math.round(book.heightMm * scale)]
  useLayoutEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (context) paint(context, book, width * SHARP, height * SHARP)
  }, [book, width, height])
  const url = book.mediumCoverUrl ?? book.coverUrl ?? null
  return (
    <div className="catalog-cover" aria-hidden style={{ width, height }}>
      <canvas ref={canvas} width={width * SHARP} height={height * SHARP} />
      {url !== null && <img src={url} alt="" data-loaded={isLoaded} onLoad={() => { setIsLoaded(true) }} />}
    </div>
  )
}

function paint(context: CanvasRenderingContext2D, book: BookView, width: number, height: number) {
  context.clearRect(0, 0, width, height)
  context.fillStyle = colorsOfBook(book).cloth
  context.fillRect(0, 0, width, height)
  // The threads of the cloth.
  for (const [length, isAcross] of [[width, true], [height, false]] as const) {
    for (let at = 0; at < length; at += 2) {
      context.fillStyle = tokens[at % 4 === 0 ? 'color.leather.light' : 'color.shadow']
      context.globalAlpha = 0.03 + hash(at, isAcross ? 1 : 2, 9) * 0.07
      if (isAcross) context.fillRect(at, 0, 1, height)
      else context.fillRect(0, at, width, 1)
    }
  }
  // The hinge of the cover, and the light from the left.
  for (const [from, to, isLight, alpha] of [[0, 0.02, false, 0.22], [0.02, 0.05, true, 0.14], [0.05, 0.07, false, 0.3], [0.07, 0.095, true, 0.12]] as const) {
    context.fillStyle = tokens[isLight ? 'color.leather.light' : 'color.shadow']
    context.globalAlpha = alpha
    context.fillRect(width * from, 0, width * (to - from), height)
  }
  context.globalAlpha = 1
  drawTitle(context, book, width, height)
}
