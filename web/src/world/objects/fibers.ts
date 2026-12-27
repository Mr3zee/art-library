import { tokens } from '../../design/design.ts'
import { hash } from '../../design/noise.ts'

/** Draws the short fibers in a paper, some darker and some brighter than it. @param blank the upper edge without fibers, in millimeters */
export function drawFibers(context: CanvasRenderingContext2D, width: number, height: number, blank: number) {
  context.save()
  context.lineCap = 'round'
  const count = Math.round((width * height) / 26)
  for (let index = 0; index < count; index++) {
    const part = (salt: number) => hash(index, salt, 9)
    const [x, y, angle, long] = [part(1) * width, blank + part(2) * height, part(3) * Math.PI, 0.7 + part(4) * 2.4]
    const [dx, dy] = [Math.cos(angle) * long, Math.sin(angle) * long]
    context.strokeStyle = tokens[part(5) < 0.6 ? 'color.night-ink.pencil' : 'color.paper.light']
    context.globalAlpha = 0.05 + part(6) * 0.1
    context.lineWidth = 0.07 + part(7) * 0.1
    context.beginPath()
    context.moveTo(x, y)
    context.quadraticCurveTo(x + dx / 2 - dy * (part(8) - 0.5), y + dy / 2 + dx * (part(8) - 0.5), x + dx, y + dy)
    context.stroke()
  }
  context.restore()
}
