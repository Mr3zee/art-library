import { BufferAttribute, BufferGeometry, Color, LatheGeometry, Matrix4, TorusGeometry, Vector2 } from 'three'
import { hash } from '../../design/noise.ts'
import type { Tokens } from '../../design/schema.ts'
import { SolidBuilder } from './SolidBuilder.ts'

/** A feather duster that hangs with the handle up. The origin is the ring at the end of the handle. */
export function buildDuster(tokens: Tokens) {
  const length = tokens['size.duster']
  const handleLength = length * 0.42
  const wood = new SolidBuilder()
  const profile = [[0, 0], [3.4, -1], [4.6, -4], [3.6, -9], [3, -14], [4.6, -22], [5.2, -34], [4.6, -46], [3.4, -56], [4.4, -60], [3.6, -64]]
  const stretch = handleLength / 64
  wood.add(new LatheGeometry(profile.map(([x = 0, y = 0]) => new Vector2(x, y * stretch)).reverse(), 24), new Matrix4())
  const brass = new SolidBuilder()
  brass.add(new TorusGeometry(4.6, 0.9, 8, 24), new Matrix4().makeTranslation(0, 4, 0))
  brass.add(
    new LatheGeometry([[5.4, -9], [5.8, -8], [5.4, -6], [5.6, -4], [4.6, -1], [3.4, 0]].map(([x = 0, y = 0]) => new Vector2(x, y)), 24),
    new Matrix4().makeTranslation(0, -handleLength, 0),
  )
  return { wood: wood.build(), brass: brass.build(), feathers: buildFeathers(length - handleLength, tokens).translate(0, -handleLength - 6, 0) }
}

/** Curved feathers in layers. Each one has a shaft, a soft outline, and its own color. */
function buildFeathers(length: number, tokens: Tokens): BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const palette = [tokens['color.feather.dark'], tokens['color.feather.base'], tokens['color.feather.light']].map((color) => new Color(color))
  const count = 240
  const steps = 7
  for (let feather = 0; feather < count; feather++) {
    const layer = feather / count
    const turn = feather * 2.399963
    const reach = length * (0.62 + 0.4 * layer) * (0.92 + hash(feather, 1, 3) * 0.16)
    const spread = 0.62 * (1 - layer * 0.75) + 0.1 + hash(feather, 2, 3) * 0.12
    const width = 4 + hash(feather, 3, 3) * 2.6
    const color = palette[Math.floor(hash(feather, 4, 3) * 2.99)] ?? new Color()
    const sideX = -Math.sin(turn)
    const sideZ = Math.cos(turn)
    const start = positions.length / 3
    for (let step = 0; step <= steps; step++) {
      const along = step / steps
      const angle = spread * (1.5 - along * 0.9)
      const out = 2 + Math.sin(angle) * reach * along
      const down = -Math.cos(angle) * reach * along
      const half = width * Math.sin((0.08 + along * 0.87) * Math.PI) ** 0.7
      for (const side of [-1, 0, 1]) {
        // The two sides bend down from the shaft.
        const bend = side === 0 ? 0 : -1.8
        positions.push(Math.cos(turn) * (out + bend) + sideX * half * side, down - Math.abs(side) * along * 4, Math.sin(turn) * (out + bend) + sideZ * half * side)
        normals.push(Math.cos(turn) * 0.86 + sideX * side * 0.5, 0.25, Math.sin(turn) * 0.86 + sideZ * side * 0.5)
        const tone = (side === 0 ? 1.25 : 0.9) * (0.7 + along * 0.4)
        colors.push(color.r * tone, color.g * tone, color.b * tone)
      }
      if (step === 0) continue
      const at = start + step * 3
      indices.push(at - 3, at, at + 1, at - 3, at + 1, at - 2, at - 2, at + 1, at + 2, at - 2, at + 2, at - 1)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
  geometry.setIndex(indices)
  return geometry
}
