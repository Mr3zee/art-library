import { tokens } from '../../design/design.ts'

let context: CanvasRenderingContext2D | null = null

/** The size of the letters of a label, as `TextSheet` prints them: a long name has smaller letters. */
export function fitLabel(text: string, width: number, size: number): number {
  context ??= document.createElement('canvas').getContext('2d')
  if (!context) return size
  const room = width - size * 0.8
  let used = size
  for (; used > size * 0.66; used *= 0.94) {
    context.font = `600 ${String(used)}px "${tokens['font.label']}"`
    if (context.measureText(text).width <= room) break
  }
  return used
}
