import type { Point } from './cutOut.ts'

/** The focus ring is outside of its element. In CSS pixels. */
const AROUND = 400
/** The rubber hides the focus ring too, so it reaches an element a little before its box. */
const RING = 8
const SVG = 'http://www.w3.org/2000/svg'

interface Size {
  width: number
  height: number
}

/**
 * @param outline in CSS pixels from the left upper corner of the element, or `null` when the rubber is away
 * @returns the path of everything but the outline, or `null` when the rubber isn't over the element
 */
export function pathAround({ width, height }: Size, outline: readonly Point[] | null): string | null {
  if (!outline || outline.length < 3) return null
  const [xs, ys] = [outline.map(({ x }) => x), outline.map(({ y }) => y)]
  if (Math.max(...xs) < -RING || Math.min(...xs) > width + RING || Math.max(...ys) < -RING || Math.min(...ys) > height + RING) return null
  const [right, bottom] = [width + AROUND, height + AROUND].map((value) => value.toFixed(1))
  return `M${String(-AROUND)} ${String(-AROUND)}H${String(right)}V${String(bottom)}H${String(-AROUND)}ZM${outline.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`
}

let names = 0
const masks = new Map<HTMLElement, SVGMaskElement>()

function remove(element: HTMLElement) {
  masks.get(element)?.ownerSVGElement?.remove()
  masks.delete(element)
  element.style.mask = ''
}

function maskOf(element: HTMLElement): SVGMaskElement {
  const known = masks.get(element)
  if (known) return known
  // React can take an element away while the rubber is over it.
  for (const each of masks.keys()) if (!each.isConnected) remove(each)
  const [svg, mask, path] = [document.createElementNS(SVG, 'svg'), document.createElementNS(SVG, 'mask'), document.createElementNS(SVG, 'path')]
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('width', '0')
  svg.setAttribute('height', '0')
  svg.style.position = 'absolute'
  mask.id = `rubber-${String(++names)}`
  mask.setAttribute('maskUnits', 'userSpaceOnUse')
  mask.setAttribute('x', String(-AROUND))
  mask.setAttribute('y', String(-AROUND))
  mask.style.setProperty('mask-type', 'alpha')
  path.setAttribute('fill-rule', 'evenodd')
  mask.append(path)
  svg.append(mask)
  document.body.append(svg)
  masks.set(element, mask)
  return mask
}

/**
 * Hides the words of an element below the rubber. The words are over the whole 3D scene, so they have a hole where the rubber is, but the reader still
 * reaches the things on the paper below it. So the hole is a mask: `clip-path`, which `cutOut` makes for the things that lie on a paper, takes the
 * presses away too.
 *
 * WebKit shows nothing outside of the box of an element with a mask. So a part that is outside of its paper, such as a tab, needs a mask of its own.
 *
 * @param corner the left upper corner of the element, in the pixels of the outline
 * @param outline `null` when the rubber is away
 */
export function hideBelowRubber(element: HTMLElement, corner: Point, outline: readonly Point[] | null) {
  if (!outline) {
    if (masks.has(element)) remove(element)
    return
  }
  const size = { width: element.offsetWidth, height: element.offsetHeight }
  const around = pathAround(size, outline.map(({ x, y }) => ({ x: x - corner.x, y: y - corner.y })))
  if (around === null) {
    if (masks.has(element)) remove(element)
    return
  }
  const mask = maskOf(element)
  mask.setAttribute('width', String(size.width + 2 * AROUND))
  mask.setAttribute('height', String(size.height + 2 * AROUND))
  mask.firstElementChild?.setAttribute('d', around)
  const url = `url("#${mask.id}")`
  if (!element.style.mask.includes(mask.id)) element.style.mask = url
}
