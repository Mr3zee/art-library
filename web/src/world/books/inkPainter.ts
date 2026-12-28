import type { Rect } from '../papers/rect.ts'
import { graphemes } from '../../texts/Formats.ts'
import { restOfInk, rowsOfInk, SMEAR } from './rubbing.ts'

/**
 * Draws the text of elements into a canvas, at the same place and with the same letters. The open book shows this
 * picture while it moves, and the elements take its place when it is at rest.
 *
 * It knows text, solid borders, the circles and paths of an SVG picture, and the ruled lines of `data-rules`. An element with `data-clip` cuts its content. A field
 * has no text nodes, so it shows its value, or an element with `data-ink` has the same text for the picture. An element with `data-rubbed` loses its ink, see `rubbing.ts`.
 *
 * The canvas stays in the memory of the graphics card where the browser can do that. Chromium needed 20 ms on a slow computer to send a page
 * from the other memory.
 *
 * @param scale pixels of the canvas for one CSS pixel
 * @param below more elements at the same place of the window, such as the other side of a card. The canvas has them one below the other, each one as high as `root`.
 * @returns the place of the picture of `root` on the window. Its edges are at whole pixels of the screen.
 */
export function paintInk(root: HTMLElement, canvas: HTMLCanvasElement, scale: number, below: readonly HTMLElement[] = []): Rect {
  const area = root.getBoundingClientRect()
  const left = Math.floor(area.left * scale)
  const top = Math.floor(area.top * scale)
  const width = Math.max(1, Math.ceil(area.right * scale) - left)
  const height = Math.max(1, Math.ceil(area.bottom * scale) - top)
  canvas.width = width
  canvas.height = height * (1 + below.length)
  const context = canvas.getContext('2d')
  if (context) {
    [root, ...below].forEach((each, index) => {
      context.save()
      context.beginPath()
      context.rect(0, index * height, width, height)
      context.clip()
      context.setTransform(scale, 0, 0, scale, -left, index * height - top)
      paintElement(context, each, area)
      context.restore()
    })
  }
  return { left: left / scale, top: top / scale, width: width / scale, height: height / scale }
}

/** @param box the place of the element, when it is known. Each question for it can make the browser compute the layout. */
function paintElement(context: CanvasRenderingContext2D, element: HTMLElement, box?: DOMRect) {
  const style = getComputedStyle(element)
  // A text for screen readers isn't on the paper.
  if (element.classList.contains('visually-hidden')) return
  const opacity = Number(style.opacity)
  if (style.display === 'none' || opacity === 0 || (style.visibility === 'hidden' && element.dataset['ink'] === undefined)) return
  if (element instanceof HTMLTextAreaElement) {
    if (element.value === '') paintValue(context, element, element.getBoundingClientRect(), style)
    return
  }
  const rubbed = element.dataset['rubbed']
  if (rubbed !== undefined) {
    paintRubbed(context, element, Number(rubbed))
    return
  }
  paintInside(context, element, style, box)
}

/** Without the ink that the rubber took away. A smear of it stays. */
function paintRubbed(context: CanvasRenderingContext2D, element: HTMLElement, rubbed: number) {
  const style = getComputedStyle(element)
  context.save()
  context.globalAlpha *= SMEAR
  paintInside(context, element, style)
  context.restore()
  context.save()
  context.beginPath()
  for (const { left, top, width, height } of restOfInk(element.getBoundingClientRect(), rowsOfInk(element), rubbed)) context.rect(left, top, width, height)
  context.clip()
  paintInside(context, element, style)
  context.restore()
}

function paintInside(context: CanvasRenderingContext2D, element: HTMLElement, style: CSSStyleDeclaration, box = element.getBoundingClientRect()) {
  context.save()
  context.globalAlpha *= Number(style.opacity)
  if (element.dataset['clip'] !== undefined) {
    context.beginPath()
    context.rect(box.left, box.top, box.width, box.height)
    context.clip()
  }
  paintBorders(context, box, style)
  if (style.outlineStyle === 'solid') paintOutline(context, box, style)
  if (element.dataset['rules'] !== undefined) paintRules(context, element, box, style)
  if (element instanceof HTMLInputElement) paintValue(context, element, box, style)
  for (const child of element.childNodes) {
    if (child instanceof HTMLElement) paintElement(context, child)
    else if (child instanceof SVGSVGElement) paintPicture(context, child)
    else if (child instanceof Text) paintText(context, child, style)
  }
  context.restore()
}

/** The shapes of a small picture, such as the ring round a rating, with the fill and the stroke of each one. Its `viewBox` has the shape of its place. */
function paintPicture(context: CanvasRenderingContext2D, picture: SVGSVGElement) {
  const { opacity } = getComputedStyle(picture)
  if (Number(opacity) === 0) return
  const box = picture.getBoundingClientRect()
  const view = picture.viewBox.baseVal
  context.save()
  context.globalAlpha *= Number(opacity)
  context.translate(box.left, box.top)
  context.scale(box.width / view.width, box.height / view.height)
  context.translate(-view.x, -view.y)
  for (const shape of picture.children) {
    const path = new Path2D(shape instanceof SVGPathElement ? (shape.getAttribute('d') ?? '') : undefined)
    if (shape instanceof SVGCircleElement) path.arc(shape.cx.baseVal.value, shape.cy.baseVal.value, shape.r.baseVal.value, 0, Math.PI * 2)
    const { fill, stroke, strokeWidth, strokeLinecap, strokeDasharray, strokeDashoffset } = getComputedStyle(shape)
    if (fill !== 'none') {
      context.fillStyle = fill
      context.fill(path)
    }
    if (stroke === 'none') continue
    context.strokeStyle = stroke
    context.lineWidth = parseFloat(strokeWidth)
    context.lineCap = strokeLinecap === 'round' ? 'round' : 'butt'
    context.setLineDash(strokeDasharray === 'none' ? [] : strokeDasharray.split(',').map(parseFloat))
    context.lineDashOffset = parseFloat(strokeDashoffset)
    context.stroke(path)
  }
  context.restore()
}

/** The value of a field with one line, or its placeholder. */
function paintValue(context: CanvasRenderingContext2D, field: HTMLInputElement | HTMLTextAreaElement, box: DOMRect, style: CSSStyleDeclaration) {
  setFont(context, style)
  const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = context.measureText('x')
  const isEmpty = field.value === ''
  if (isEmpty) {
    const hint = getComputedStyle(field, '::placeholder')
    context.fillStyle = hint.color
    context.globalAlpha *= Number(hint.opacity)
  }
  context.fillText(isEmpty ? field.placeholder : field.value, box.left + parseFloat(style.paddingLeft), box.top + (box.height + ascent - descent) / 2, box.width)
}

function setFont(context: CanvasRenderingContext2D, style: CSSStyleDeclaration) {
  context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  context.fillStyle = style.color
  context.direction = style.direction === 'rtl' ? 'rtl' : 'ltr'
  context.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing
  context.textAlign = 'left'
  context.textBaseline = 'alphabetic'
}

function paintBorders(context: CanvasRenderingContext2D, box: DOMRect, style: CSSStyleDeclaration) {
  const top = parseFloat(style.borderTopWidth)
  const bottom = parseFloat(style.borderBottomWidth)
  const left = parseFloat(style.borderLeftWidth)
  if (top > 0 && bottom > 0 && left > 0) {
    context.strokeStyle = style.borderTopColor
    context.lineWidth = top
    const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, box.width / 2, box.height / 2)
    const isRound = style.borderTopLeftRadius.endsWith('%')
    context.beginPath()
    if (isRound) context.ellipse(box.left + box.width / 2, box.top + box.height / 2, (box.width - top) / 2, (box.height - top) / 2, 0, 0, Math.PI * 2)
    else context.roundRect(box.left + top / 2, box.top + top / 2, box.width - top, box.height - top, Math.max(0, radius - top / 2))
    context.stroke()
    return
  }
  if (top > 0) {
    context.fillStyle = style.borderTopColor
    context.fillRect(box.left, box.top, box.width, top)
  }
  if (bottom > 0) {
    context.fillStyle = style.borderBottomColor
    context.fillRect(box.left, box.bottom - bottom, box.width, bottom)
  }
}

/** The line around the element with the focus of the keyboard. */
function paintOutline(context: CanvasRenderingContext2D, box: DOMRect, style: CSSStyleDeclaration) {
  const width = parseFloat(style.outlineWidth)
  if (!(width > 0)) return
  const out = parseFloat(style.outlineOffset) + width / 2
  const size = { width: box.width + 2 * out, height: box.height + 2 * out }
  const isRound = style.borderTopLeftRadius.endsWith('%')
  const radius = isRound ? Math.min(size.width, size.height) / 2 : Math.max(0, (parseFloat(style.borderTopLeftRadius) || 0) + out)
  context.strokeStyle = style.outlineColor
  context.lineWidth = width
  context.beginPath()
  context.roundRect(box.left - out, box.top - out, size.width, size.height, radius)
  context.stroke()
}

/** The lines of the library card. CSS draws the same lines as a background that scrolls with the text. */
function paintRules(context: CanvasRenderingContext2D, element: HTMLElement, box: DOMRect, style: CSSStyleDeclaration) {
  const step = parseFloat(style.lineHeight)
  if (!(step > 0)) return
  const thickness = Math.max(1, step * RULE_SHARE)
  context.fillStyle = style.getPropertyValue('--rule-color').trim() || style.color
  for (let y = step - (element.scrollTop % step); y <= box.height + 0.5; y += step) {
    context.fillRect(box.left, box.top + y - thickness, box.width, thickness)
  }
}

/** The thickness of a ruled line, in parts of the height of a line. */
export const RULE_SHARE = 0.045

function paintText(context: CanvasRenderingContext2D, node: Text, style: CSSStyleDeclaration) {
  if (node.data.trim() === '') return
  setFont(context, style)
  const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = context.measureText('x')
  for (const line of linesOf(node)) {
    const text = style.textTransform === 'uppercase' ? line.text.toUpperCase() : line.text
    context.fillText(text, line.left, line.top + (line.height * ascent) / (ascent + descent))
  }
}

interface Line {
  text: string
  left: number
  top: number
  height: number
}

/** The lines as the browser broke them. */
function linesOf(node: Text): Line[] {
  const range = document.createRange()
  const lines: Line[] = []
  let offset = 0
  let start = 0
  let current: DOMRect | null = null
  const push = (end: number) => {
    const text = node.data.slice(start, end).replace(/\s+/g, ' ')
    if (current && text.trim() !== '') {
      range.setStart(node, start)
      range.setEnd(node, end)
      const box = range.getBoundingClientRect()
      const lead = text.length - text.trimStart().length
      lines.push({ text: lead > 0 && lines.length > 0 ? text.trimStart() : text.trimEnd(), left: box.left, top: current.top, height: current.height })
    }
  }
  for (const letter of graphemes(node.data)) {
    range.setStart(node, offset)
    range.setEnd(node, offset + letter.length)
    const box = range.getClientRects()[0]
    if (box && box.width > 0) {
      if (current && Math.abs(box.top - current.top) > box.height * 0.5) {
        push(offset)
        start = offset
        current = box
      }
      current ??= box
    }
    offset += letter.length
  }
  push(offset)
  return lines
}
