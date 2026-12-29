import { BufferAttribute, BufferGeometry, Vector3 } from 'three'
import { smooth } from '../../books/pose.ts'
import { FILM } from './friendsSetForms.ts'
import type { PartPiece, PartsMesh } from '../../objects/PartsMesh.ts'

/** The film of a cartridge, in millimeters. */
const DRAWN = { all: 210, first: { beside: 34, below: 112 } } as const
export const FILM_LENGTH = DRAWN.all
/** The film keeps the round form of its reel, so it goes up and down. */
const WAVE = { angle: 0.75, length: 95 } as const
/** Without this space beside the cartridge, the film goes down along its edge, and it turns below it. So it never lies on the words. All are millimeters of film. */
const CURL = { needs: 40, down: 6, until: 68, turned: 88 } as const
const isBeside = (space: number) => space >= CURL.needs

/** The length after the first pull: the reader sees some film. */
export const firstPull = (space: number) => isBeside(space) ? DRAWN.first.beside : DRAWN.first.below
/** The film hangs down by its weight, up to this angle. */
const HANG = { angle: 0.5, takes: 30 } as const

/** All lines across the film are parallel to this one, so it bends as real film does, and nothing stretches. The reader sees its face, also where it hangs down. */
export const ACROSS = new Vector3(0.42, 0.66, 0.62).normalize()
const ALONG = new Vector3(-1, 0, 0).addScaledVector(ACROSS, ACROSS.x).normalize()
const DOWN = new Vector3().crossVectors(ALONG, ACROSS)
if (DOWN.y > 0) DOWN.negate()

/** The direction of the film at a distance from the cartridge. 0 is straight out of it, and a positive angle goes down. */
export function headingAt(distance: number, space: number): number {
  const hang = HANG.angle * (1 - Math.exp(-distance / HANG.takes))
  const wave = WAVE.angle * Math.sin((2 * Math.PI * distance) / WAVE.length) * Math.min(1, distance / WAVE.length)
  if (isBeside(space)) return hang + wave
  return (Math.PI / 2) * (smooth(0, CURL.down, distance) + smooth(CURL.until, CURL.turned, distance)) + 0.4 * Math.sin((distance - CURL.turned) / 14) * smooth(CURL.turned, CURL.turned + 20, distance)
}

/**
 * The middle line of the film from the cartridge to its free end. The way stays, and the film goes along it.
 *
 * @param length how far the film is out
 * @param space the free space beside the cartridge, in millimeters
 */
export function planFilm(length: number, space: number, points: readonly Vector3[]) {
  const step = length / (points.length - 1)
  const fine = 8
  const at = new Vector3()
  for (const [index, point] of points.entries()) {
    point.copy(at)
    for (let part = 0; part < fine; part++) {
      const heading = headingAt((index + (part + 0.5) / fine) * step, space)
      at.addScaledVector(ALONG, (Math.cos(heading) * step) / fine).addScaledVector(DOWN, (Math.sin(heading) * step) / fine)
    }
  }
}

/** The points of the way for one length of the picture on the film. */
const FINE = 4
const PIECES = Math.ceil(DRAWN.all / FILM.height)
/** The back of a film is dull. */
const BACK = 0.62

/** The film as it lies flat: X is the distance from its free end, and Y goes across. */
export function buildDrawnFilm(): PartPiece[] {
  const [position, normal, uv, tint, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []]
  for (const side of [1, -1]) for (let piece = 0; piece < PIECES; piece++) for (let part = 0; part < FINE; part++) {
    const first = position.length / 3
    for (const [along, across] of [[part, 0], [part + 1, 0], [part, 1], [part + 1, 1]] as const) {
      position.push((piece + along / FINE) * FILM.height, (across - 0.5) * FILM.width, side * 0.08)
      normal.push(0, 0, side)
      uv.push(across, along / FINE)
      tint.push(side > 0 ? 1 : BACK)
    }
    const corners = [first, first + 1, first + 2, first + 1, first + 3, first + 2]
    indices.push(...(side > 0 ? corners : corners.reverse()))
  }
  const geometry = new BufferGeometry()
  for (const [name, list, size] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['tint', tint, 1]] as const) geometry.setAttribute(name, new BufferAttribute(new Float32Array(list), size))
  geometry.setIndex(indices)
  return [{ geometry, slot: 'drawn' }]
}

/** Lays the film from the mouth of the cartridge along its way. */
export class FilmWay {
  private readonly points = Array.from({ length: PIECES * FINE + 1 }, () => new Vector3())
  private space = -1

  lay(mesh: PartsMesh, part: number, mouth: { x: number; y: number; z: number }, length: number, space: number) {
    const { points } = this
    if (this.space !== space) {
      this.space = space
      planFilm(DRAWN.all, space, points)
    }
    const step = DRAWN.all / (points.length - 1)
    const [from, to] = [new Vector3(), new Vector3()]
    mesh.bend(part, (point, normal) => {
      const distance = Math.max(0, length - point.x) / step
      const at = Math.min(points.length - 2, Math.floor(distance))
      from.copy(points[at] ?? from)
      to.copy(points[at + 1] ?? to)
      const [across, side] = [point.y, normal.z]
      normal.subVectors(to, from).normalize().cross(ACROSS).multiplyScalar(-side)
      if ((normal.z < 0) === side > 0) normal.negate()
      point.lerpVectors(from, to, distance - at).addScaledVector(ACROSS, across).addScaledVector(normal, 0.08)
      point.x += mouth.x
      point.y += mouth.y
      point.z += mouth.z
    })
  }
}
