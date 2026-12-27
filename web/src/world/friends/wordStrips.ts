import { cutOut, type Point } from '../papers/cutOut.ts'
import { isFront, pointOn, transformTo, type Quad } from './quad.ts'

/** The tabs are outside of the page. */
const BESIDE = 80

/**
 * The words on a leaf that bends. A page of the browser is always flat, so each strip of the leaf has a copy of the words and shows only its part.
 * The copies are only a picture: nobody can press them, and a screen reader doesn't see them.
 */
export class WordStrips {
  private readonly host: HTMLElement
  private strips: { strip: HTMLElement; words: HTMLElement }[] = []

  constructor(host: HTMLElement) {
    this.host = host
  }

  /** @param source the words of the page, or `null` when no leaf turns */
  fill(source: HTMLElement | null, count: number) {
    this.strips = []
    for (let index = 0; source && index < count; index++) {
      const words = source.cloneNode(true) as HTMLElement
      words.inert = true
      words.style.visibility = 'visible'
      words.style.transform = words.style.clipPath = 'none'
      for (const each of [words, ...words.querySelectorAll<HTMLElement>('[data-card]')]) {
        delete each.dataset['side']
        delete each.dataset['card']
      }
      const strip = document.createElement('div')
      strip.className = 'book-strip'
      strip.append(words)
      this.strips.push({ strip, words })
    }
    this.host.replaceChildren(...this.strips.map(({ strip }) => strip))
  }

  /** @param quads the places of the strips on the window, from the left edge of the page to the right one */
  place(quads: readonly Quad[], width: number, height: number, holes: readonly (readonly Point[])[]) {
    const wide = width / Math.max(1, quads.length)
    for (const [index, { strip, words }] of this.strips.entries()) {
      const quad = quads[index]
      const isVisible = quad !== undefined && isFront(quad)
      strip.style.visibility = words.style.visibility = isVisible ? 'visible' : 'hidden'
      if (!isVisible) continue
      const left = index * wide
      const right = width - left - wide
      strip.style.width = `${String(width)}px`
      strip.style.height = `${String(height)}px`
      strip.style.transform = [transformTo(wide, height, quad), `translateX(${(-left).toFixed(2)}px)`].join(' ')
      strip.style.clipPath = `inset(0 ${index === quads.length - 1 ? String(-BESIDE) : right.toFixed(2)}px 0 ${index === 0 ? String(-BESIDE) : left.toFixed(2)}px)`
      const onStrip = pointOn(wide, height, quad)
      const holesOnPage = holes.map((hole) => hole.map((point) => {
        const { x, y } = onStrip(point)
        return { x: x + left, y }
      }))
      words.style.clipPath = cutOut({ width, height }, { x: width / 2, y: height / 2, angle: 0, scaleX: 1, scaleY: 1 }, holesOnPage) || 'none'
    }
  }
}
