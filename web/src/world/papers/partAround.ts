import type { Sheet } from '../books/spread.ts'

const mm = (value: number) => `calc(var(--mm) * ${value.toFixed(3)})`

/** The clip path of a paper without the part under the private note, because the text is over the 3D scene. */
export function partAround({ left, top, width, height }: Sheet): string {
  const [x1, y1, x2, y2] = [left, top, left + width, top + height].map(mm)
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${[[x1, y1], [x1, y2], [x2, y2], [x2, y1], [x1, y1]].map((each) => each.join(' ')).join(', ')}, 0 0)`
}
