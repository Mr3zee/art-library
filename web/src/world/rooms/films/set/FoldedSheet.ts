import { Group, Mesh, PlaneGeometry, Vector3, type BufferGeometry } from 'three'
import { tokens } from '../../../../design/design.ts'
import { prefersReducedMotion } from '../../../../design/reducedMotion.ts'
import type { Engine } from '../../../Engine.ts'
import { isFront, transformTo, type Quad } from '../../../friends/quad.ts'
import { cutPaper } from '../../../friends/TornCard3D.ts'
import type { Materials } from '../../../materials/materials.ts'
import { joinGeometries } from '../../../objects/joinGeometries.ts'
import { cutOut, outlineOf, type Point } from '../../../papers/cutOut.ts'
import type { PaperParts } from '../../../papers/PaperLayer.tsx'
import type { Paper, ScreenPose } from '../../../papers/Papers.ts'
import type { Rect } from '../../../papers/rect.ts'
import { SOLID } from '../../../solidMarks.ts'
import { CLEAR, LEAVES, middleInCase, planLeaves, UNFOLD_SECONDS, type FoldSide, type LeafPose } from './foldPlan.ts'

const UNIT = tokens['size.slip-grain']
/** The light and the dark side of a crease. It stays in the flat sheet. */
const CREASE = [{ at: -0.45, tint: 0.9 }, { at: 0.45, tint: 1.05 }] as const
/** The back of the sheet gets a little less light. */
const BACK = { tint: 0.9, z: -0.3 } as const

const corners = (low: number, high: number, side: FoldSide): readonly Point[] => {
  const [from, to] = side === 'right' ? [{ x: low, y: 0 }, { x: high, y: 1 }] : [{ x: 0, y: 1 - high }, { x: 1, y: 1 - low }]
  return [from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }]
}

/** The same piece of paper from behind. */
function turned(front: BufferGeometry): BufferGeometry {
  const back = front.clone()
  const [normal, { index }] = [back.getAttribute('normal'), back]
  for (let at = 0; at < normal.count; at++) normal.setXYZ(at, -normal.getX(at), -normal.getY(at), -normal.getZ(at))
  if (index) back.setIndex([...index.array].reverse())
  return back.translate(0, 0, BACK.z)
}

/**
 * A sheet of three leaves. It leaves its case folded, and unfolds when it is clear of the case. On its way back, it folds first.
 *
 * Its words are one HTML element. While the sheet isn't flat, this element shows only the first leaf, and copies that nobody can press show the others.
 */
export class FoldedSheet {
  private readonly watchers = new Set<() => void>()
  private readonly engine: Engine
  private readonly place: Rect
  private readonly slot: Rect
  private readonly side: FoldSide
  private leaves: Group[] = []
  private shade: Mesh | null = null
  private words: HTMLElement | null = null
  private copies: HTMLElement[] = []
  private isWanted = false
  private isClear = false
  /** From 0 for the folded sheet to 1 for the flat one. */
  private open = 0

  constructor(engine: Engine, { place, slot, side }: { place: Rect; slot: Rect; side: FoldSide }) {
    this.engine = engine
    this.place = place
    this.slot = slot
    this.side = side
  }

  /** The sheet unfolds, is flat, or folds. It is not on its way into or out of the case. */
  readonly isUnfolded = (): boolean => this.open > 0 || (this.isWanted && this.isClear)

  /** @param onChange runs when the sheet begins to unfold, and when it is folded again. @returns stops it */
  readonly watch = (onChange: () => void): (() => void) => {
    this.watchers.add(onChange)
    return () => {
      this.watchers.delete(onChange)
    }
  }

  private tell() {
    for (const watcher of this.watchers) watcher()
  }

  /** The length of the sheet along its way out, in its units. */
  private get length(): number {
    return (this.side === 'right' ? this.place.width : this.place.height) / UNIT
  }

  readonly home = (z: number): ScreenPose => ({ ...middleInCase(this.slot, this.place, this.side), scale: 1, angle: 0, z })

  readonly build = (materials: Materials): PaperParts => {
    const [width, height] = [this.place.width / UNIT, this.place.height / UNIT]
    this.shade = new Mesh(new PlaneGeometry(width + 6.8, height + 6.8).translate(0.4, -1.4, -0.5), materials.shade)
    let start = 0
    this.leaves = LEAVES.map((share, index) => {
      const [low, high] = [start, index === LEAVES.length - 1 ? 1 : start + share]
      start = high
      const face = cutPaper(corners(low, high, this.side), width, height, 1)
      const back = turned(cutPaper(corners(low, high, this.side), width, height, BACK.tint))
      const creases = [...(index > 0 ? [low] : []), ...(index < LEAVES.length - 1 ? [high] : [])].flatMap((crease) => CREASE.flatMap(({ at, tint }) => {
        const [from, to] = [crease + (at - 0.4) / this.length, crease + (at + 0.4) / this.length]
        const [least, most] = [Math.max(low, from), Math.min(high, to)]
        return most > least ? [cutPaper(corners(least, most, this.side), width, height, tint, 0.02)] : []
      }))
      const parts = [face, back, ...creases]
      const geometry = joinGeometries(parts)
      for (const part of parts) part.dispose()
      const hinge = this.hingeOf(low * this.length)
      const mesh = new Mesh(geometry.translate(-hinge.x, -hinge.y, 0), materials.indexCard)
      mesh.receiveShadow = true
      mesh.userData[SOLID] = true
      return new Group().add(mesh)
    })
    this.pose()
    return {
      parts: [this.shade, ...this.leaves],
      isLevel: true,
      onWay: (value) => {
        this.isClear = value >= CLEAR
        this.check()
      },
      onPlace: () => { this.placeWords() },
      dispose: () => {
        this.engine.motor.stop(this.step)
        this.flatten()
        for (const object of [this.shade, ...this.leaves]) object?.traverse((each) => { if (each instanceof Mesh) (each as Mesh).geometry.dispose() })
      },
    }
  }

  /** @param words the element with the words. Its parent gets the hole for the case. @returns takes the words off the sheet */
  print(words: HTMLElement): () => void {
    this.words = words
    this.placeWords()
    return () => {
      this.flatten()
      this.words = null
    }
  }

  setOpen(isOpen: boolean) {
    this.isWanted = isOpen
    this.check()
  }

  private check() {
    if (this.isWanted ? !this.isClear || this.open === 1 : this.open === 0) return
    if (this.isWanted) this.tell()
    this.engine.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const share = seconds / (prefersReducedMotion() ? UNFOLD_SECONDS.calm : UNFOLD_SECONDS.full)
    this.open = this.isWanted ? Math.min(1, this.open + share) : Math.max(0, this.open - share)
    this.pose()
    this.placeWords()
    this.engine.changeShadows()
    if (this.open !== (this.isWanted ? 1 : 0)) return true
    if (!this.isWanted) this.tell()
    return false
  }

  /** A place on the sheet at this distance from its start. The middle of the sheet is the origin. */
  private hingeOf(along: number): Point {
    return this.side === 'right' ? { x: along - this.length / 2, y: 0 } : { x: 0, y: along - this.length / 2 }
  }

  private pose() {
    const plan = planLeaves(this.length, this.open)
    for (const [index, { along, up, turn }] of plan.entries()) {
      const { x, y } = this.hingeOf(along)
      const leaf = this.leaves[index]
      leaf?.position.set(x, y, up)
      leaf?.rotation.set(this.side === 'top' ? turn : 0, this.side === 'right' ? -turn : 0, 0)
    }
    this.poseShade(plan[2])
  }

  /** The shadow behind the sheet is as long as the leaves that lie over it. */
  private poseShade({ along }: LeafPose) {
    if (!this.shade) return
    const share = Math.max(LEAVES[0], along / this.length + LEAVES[2])
    const { x, y } = this.hingeOf((share * this.length) / 2)
    this.shade.position.set(x, y, 0)
    this.shade.scale.set(this.side === 'right' ? share : 1, this.side === 'top' ? share : 1, 1)
  }

  private get paper(): Paper | undefined {
    return this.engine.papers.all.find(({ group }) => group === this.shade?.parent)
  }

  private placeWords() {
    const { words } = this
    const [now] = this.paper?.covered ?? []
    if (!words || !now) return
    this.cutBehindCase(words, now)
    if (this.open === 1) {
      this.flatten()
      return
    }
    if (this.copies.length === 0) this.copyWords(words)
    const { width, height } = this.place
    let start = 0
    for (const [index, element] of [words, ...this.copies].entries()) {
      // The leaves on the first one hide its words.
      const end = index === 0 ? this.freeEnd(now) : start + (LEAVES[index] ?? 0)
      element.style.clipPath = this.side === 'right'
        ? `inset(0 ${((1 - end) * 100).toFixed(3)}% 0 ${(start * 100).toFixed(3)}%)`
        : `inset(${((1 - end) * 100).toFixed(3)}% 0 ${(start * 100).toFixed(3)}% 0)`
      const from = start
      start += LEAVES[index] ?? 0
      if (index === 0) continue
      const quad = this.quadOf(index, from, now)
      const isShown = quad !== null && isFront(quad)
      element.style.visibility = isShown ? '' : 'hidden'
      if (isShown) element.style.transform = transformTo(width, height, quad)
    }
  }

  /** The part of the sheet, from the case on, where nothing lies on the first leaf. */
  private freeEnd({ left, top }: Rect): number {
    const { width, height } = this.place
    const second = LEAVES[0] + LEAVES[1]
    const ends = [this.seenAt(1, LEAVES[0], second), this.seenAt(2, second, second)].map((point) => (this.side === 'right' ? (point.x - left) / width : 1 - (point.y - top) / height))
    return Math.max(0, Math.min(LEAVES[0], ...ends))
  }

  /** Where the window shows a line across a leaf. @param start the start of the leaf @param along the place of the line, both in parts of the sheet */
  private seenAt(index: number, start: number, along: number): Point {
    const leaf = this.leaves[index]
    if (!leaf) return { x: Infinity, y: -Infinity }
    leaf.updateWorldMatrix(true, false)
    const distance = (along - start) * this.length
    const { x, y, z } = leaf.localToWorld(this.side === 'right' ? new Vector3(distance, 0, 0) : new Vector3(0, distance, 0))
    return this.engine.project(x, y, z)
  }

  /** The corners of the whole sheet if it lay in the plane of this leaf, from the corner of the words. */
  private quadOf(index: number, start: number, { left, top }: Rect): Quad | null {
    const leaf = this.leaves[index]
    if (!leaf) return null
    leaf.updateWorldMatrix(true, false)
    const [width, height] = [this.place.width / UNIT / 2, this.place.height / UNIT / 2]
    const hinge = this.hingeOf(start * this.length)
    const at = (x: number, y: number) => {
      const point = leaf.localToWorld(new Vector3(x - hinge.x, y - hinge.y, 0))
      const seen = this.engine.project(point.x, point.y, point.z)
      return { x: seen.x - left, y: seen.y - top }
    }
    return [at(-width, height), at(width, height), at(-width, -height), at(width, -height)]
  }

  /** All words are over the whole 3D scene, so the ones that are still in the case need a hole. */
  private cutBehindCase(words: HTMLElement, now: Rect) {
    const { parentElement } = words
    if (!parentElement) return
    const { left, top, width, height } = this.slot
    const front = outlineOf([{ x: left, y: top }, { x: left + width, y: top }, { x: left, y: top + height }, { x: left + width, y: top + height }])
    parentElement.style.clipPath = cutOut(this.place, { x: now.left + now.width / 2, y: now.top + now.height / 2, angle: 0, scaleX: 1, scaleY: 1 }, [front])
  }

  private copyWords(words: HTMLElement) {
    this.copies = LEAVES.slice(1).map(() => {
      const copy = words.cloneNode(true) as HTMLElement
      copy.inert = true
      copy.ariaHidden = 'true'
      copy.classList.add('leaf-words')
      for (const each of copy.querySelectorAll('[id]')) each.removeAttribute('id')
      words.parentElement?.append(copy)
      const [from, to] = [words.querySelectorAll('*'), copy.querySelectorAll('*')]
      from.forEach(({ scrollTop }, index) => {
        const twin = to[index]
        if (scrollTop > 0 && twin) twin.scrollTop = scrollTop
      })
      return copy
    })
  }

  private flatten() {
    for (const copy of this.copies) copy.remove()
    this.copies = []
    if (this.words) this.words.style.clipPath = ''
  }
}
