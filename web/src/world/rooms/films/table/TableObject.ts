import { Color, Group, Mesh, MeshBasicMaterial, PlaneGeometry, type Material, type MeshStandardMaterial } from 'three'
import { tokens } from '../../../../design/design.ts'
import { prefersReducedMotion } from '../../../../design/reducedMotion.ts'
import { playSound } from '../../../../sound/player.ts'
import type { RoomExtra } from '../../../Engine.ts'
import type { LightTableHost, TableGuest } from '../../../films/lightTableHost.ts'
import type { RoomTable } from '../../../films/roomTable.ts'
import type { Rect } from '../../../papers/rect.ts'
import type { Materials } from '../../../materials/materials.ts'
import { blank, createSolidMaterial } from '../../../materials/solidMaterial.ts'
import { Handled } from '../../../objects/handled.ts'
import type { LampObject } from '../../../objects/LampObject.ts'
import type { LiftObject } from '../../../objects/LiftObject.ts'
import type { Public } from '../../../objects/RoomObject.ts'
import { paintOf } from '../paints.ts'
import { PartsMesh, type PartPiece } from '../../../objects/PartsMesh.ts'
import { SOLID } from '../../../solidMarks.ts'
import { Spring, type Motor } from '../../../springs.ts'
import { blackParts, blackPlaces, brassParts, brassPlaces, buildGlass, buildSheet, creamParts, creamPlaces, filmPlaces, lightSheet, orangeParts, orangePlaces, sheetPlace } from './tableForm.ts'
import { GATE_SHARE, gateOver, isBehindVeil, mixGate, onLift, onWay, pictureSize, TABLE, WHOLE, type Gate } from './tablePlan.ts'

/** The table has this name on the platform of the lift, between the items. */
export const LOAD = 'light-table'
/** The light of the glass, in parts of a white paper: dark, and with its lamp. */
const [DARK, SHINE] = [0.2, 1.25]
/** The same for the picture. It isn't brighter than on the screen, so the reader sees its real colors. */
const [PICTURE_DARK, PICTURE_SHINE] = [0.16, 1]
/** The smoked film lets this part of the light through. */
const SMOKE = 0.7
/** The picture starts when the lamp is so bright. */
const LAMP_ON = 0.8
/** The way has more parts than the way of a can, so it takes longer. */
const LONG_WAY = 1.4
/** The handle folds after the quarter turn, in this last part of the way. */
const FOLD_FROM = 0.86

/**
 * Where the table is:
 *
 * - `home`: below the floor. It isn't in the picture.
 * - `rising`: on the platform, on its way up.
 * - `out`: on its way to the reader, or near the reader.
 * - `back`: on its way to the platform.
 * - `sinking`: on the platform, on its way down.
 */
type Phase = 'home' | 'waiting' | 'rising' | 'out' | 'back' | 'sinking'

/** The part of the picture in the window, see `gateOver`. */
export type TablePart = Parameters<typeof gateOver>[1]

interface Paint {
  parts: PartsMesh
  mesh: Mesh
}

/** The light table: it comes up through the lift, and it stands upright near the reader. */
export class TableObject implements RoomExtra, RoomTable, TableGuest {
  readonly group = new Group()
  readonly kind = 'mover'
  phase: Phase = 'home'
  /** The table is below the floor again. */
  onHome: () => void = () => undefined
  /** The picture and the window are at their places, so the reader can move the window. */
  onReady: (isReady: boolean) => void = () => undefined
  /** The table moved, so its shadow did too. */
  onMove: () => void = () => undefined
  private readonly lift: Public<LiftObject>
  private readonly motor: Motor
  private readonly lampOfRoom: Pick<LampObject, 'hold' | 'isSteady'>
  private readonly host: LightTableHost
  private readonly wheelLeft: number
  /** The graphics card has the forms of the table, so it can come. */
  private isLoaded = false
  /** From 0 on the platform to 1 near the reader. */
  private readonly way = new Handled(0, 0.0004, { ...tokens['motion.travel'], duration: tokens['motion.travel'].duration * LONG_WAY, bounce: 0 })
  private readonly lamp = new Spring(0, 0.004, { duration: tokens['motion.turn'] / 1000, bounce: 0 })
  private readonly paints: Record<'cream' | 'black' | 'brass' | 'orange', Paint>
  private readonly glass: Mesh
  private readonly light = { value: new Color() }
  private readonly films: Mesh[]
  private readonly sheet: Mesh
  private readonly sheetPaint: MeshStandardMaterial
  private readonly sheetLight = { value: new Color() }
  /** Brings the next picture as soon as none is on the glass. */
  private swap: (() => void) | null = null
  private part: TablePart | null = null
  /** From 0 at the edge of the window to 1 on the glass. */
  private readonly slide = new Spring(0, 0.0004, { duration: (tokens['motion.turn'] / 1000) * 1.6, bounce: 0 })
  /** The way of the bars from `gateFrom` to the part of the picture. */
  private readonly bars = new Spring(1, 0.0008, { duration: tokens['motion.turn'] / 1000, bounce: 0 })
  private gateFrom: Gate = WHOLE
  private gateTo: Gate = WHOLE
  private isReady = false
  private readonly own: Material[]
  private gate: Gate = WHOLE

  /** @param parts `wheelLeft` is the left side of the wheel, because the table passes beside it */
  constructor({ materials, lift, lamp, motor, host, wheelLeft }: { wheelLeft: number; materials: Materials; lift: Public<LiftObject>; lamp: Pick<LampObject, 'hold' | 'isSteady'>; motor: Motor; host: LightTableHost }) {
    this.lift = lift
    this.lampOfRoom = lamp
    this.motor = motor
    this.host = host
    this.wheelLeft = wheelLeft
    const paint = (pieces: PartPiece[][], material: Material): Paint => {
      const parts = new PartsMesh(pieces, () => LOAD)
      const mesh = new Mesh(parts.geometry, material)
      mesh.receiveShadow = true
      mesh.userData[SOLID] = true
      parts.castShadow(mesh)
      return { parts, mesh }
    }
    this.paints = {
      cream: paint(creamParts(), paintOf(materials, 'cream')),
      black: paint(blackParts(), paintOf(materials, 'black')),
      brass: paint(brassParts(), materials.brass),
      orange: paint(orangeParts(), paintOf(materials, 'orange')),
    }
    // The glass has its own light, so it is as bright by night as by day.
    const lit = createSolidMaterial({ roughness: 0.3, color: tokens['color.paper.light'] }, { hasPictures: true, night: { uNight: { value: 1 }, uNightPage: this.light, uDayPage: { value: 0 } } })
    this.glass = new Mesh(buildGlass(), lit)
    const smoke = new MeshBasicMaterial({ color: tokens['color.shadow'], transparent: true, opacity: SMOKE, depthWrite: false })
    const sheet = new PlaneGeometry(1, 1)
    this.films = filmPlaces(WHOLE).map(() => {
      const film = new Mesh(sheet, smoke)
      film.matrixAutoUpdate = false
      return film
    })
    this.sheetPaint = createSolidMaterial({ roughness: 0.4, map: blank }, { hasPictures: true, hasScreenColors: true, night: { uNight: { value: 1 }, uNightPage: this.sheetLight, uDayPage: { value: 0 } } })
    this.sheet = new Mesh(buildSheet(), this.sheetPaint)
    this.sheet.visible = false
    this.sheet.position.z = TABLE.slot.z
    this.own = [lit, smoke, this.sheetPaint]
    this.group.add(...Object.values(this.paints).map(({ mesh }) => mesh), this.glass, this.sheet, ...this.films)
    this.group.visible = false
    this.setGate(WHOLE)
    this.shine()
    motor.lead(this.step)
    lift.onRide = () => { if (this.isOnLift) this.update() }
  }

  private get isOnLift(): boolean {
    return this.phase === 'rising' || this.phase === 'sinking'
  }

  /** The table is near the reader and at rest. */
  get isNear(): boolean {
    return this.phase === 'out' && this.way.value === 1 && this.way.isAtRest
  }

  private get picture() {
    return this.host.tablePicture
  }

  /** The table waits for this, because its forms are too much for one frame of its motion. */
  loaded() {
    this.isLoaded = true
    this.wake()
  }

  /** The table comes up, or it turns around on its way back. */
  come() {
    if (this.phase === 'home') this.phase = 'waiting'
    else if (this.phase === 'back') this.phase = 'out'
    else if (this.phase === 'sinking') {
      this.lift.run.isSinking = false
      this.phase = 'rising'
    }
    this.wake()
  }

  /** The table goes home from each point of its way. */
  goHome() {
    if (this.phase === 'waiting') {
      this.phase = 'home'
      this.leave()
    }
    else if (this.phase === 'rising') {
      this.lift.run.isSinking = true
      this.phase = 'sinking'
    } else if (this.phase === 'out') this.phase = 'back'
    this.wake()
  }

  private wake() {
    this.motor.start(this.step)
    this.lift.wake()
  }

  /** The picture in the hand is there now, or it is another one. */
  pictureChanged() {
    this.wake()
  }

  changePicture(swap: () => void) {
    this.swap = swap
    this.wake()
  }

  pictureRect(ratio: number): Rect {
    return this.rectOf(pictureSize(ratio))
  }

  bodyRect(): Rect {
    return this.rectOf(TABLE)
  }

  /** A part with this size around the middle of the table, on the window. */
  private rectOf({ width, height }: { width: number; height: number }): Rect {
    const { x, y, unit } = this.host.planTable().table
    return { left: x - (width / 2) * unit, top: y - (height / 2) * unit, width: width * unit, height: height * unit }
  }

  setPart(part: TablePart | null, isAtOnce: boolean) {
    this.part = part
    if (isAtOnce && this.isReady) {
      this.gateFrom = this.gateTo = this.wantedGate
      this.bars.jump(1)
      this.setGate(this.gateTo)
      this.motor.redraw()
      this.onMove()
    } else {
      this.aimGate()
      this.wake()
    }
  }

  /** The bars stay around the whole glass until the picture is there. */
  private get wantedGate(): Gate {
    return this.picture && this.part && this.isNear && this.slide.value === 1 ? gateOver(this.picture.ratio, this.part) : WHOLE
  }

  private aimGate() {
    const to = this.wantedGate
    if (to.left === this.gateTo.left && to.right === this.gateTo.right && to.top === this.gateTo.top && to.bottom === this.gateTo.bottom) return
    this.gateFrom = this.gate
    this.gateTo = to
    this.bars.jump(0)
    this.bars.aim(1)
  }

  /** The window goes to this part of the glass. */
  setGate(gate: Gate) {
    this.gate = gate
    const places = { brass: brassPlaces(gate), black: blackPlaces(gate), cream: creamPlaces(gate), orange: orangePlaces(gate, this.fold) }
    for (const [name, matrices] of Object.entries(places)) {
      const { parts } = this.paints[name as keyof typeof places]
      let hasMoved = false
      for (const [part, matrix] of matrices.entries()) hasMoved = parts.place(part, matrix) || hasMoved
      if (hasMoved) parts.settle()
    }
    for (const [index, matrix] of filmPlaces(gate).entries()) {
      const film = this.films[index]
      if (!film) continue
      film.matrix.copy(matrix)
      film.matrixWorldNeedsUpdate = true
    }
  }

  /** From 0 for the handle in use to 1 for the folded one. */
  private get fold(): number {
    return 1 - Math.min(1, Math.max(0, (this.way.value - FOLD_FROM) / (1 - FOLD_FROM)))
  }

  private readonly step = (seconds: number): boolean => {
    const { lift: { run }, way, lamp, host, slide, bars, lampOfRoom } = this
    if (prefersReducedMotion()) return this.jump()
    const [before, load] = [this.phase, run.load]
    this.swapNow(slide.value === 0)
    // Nobody sees the platform below the shut flaps, so the table gets on it there.
    if (this.phase === 'waiting' && !host.isAside) host.makeRoom(this)
    // A change of the light costs a frame almost as much as the table does. So one of them waits for the other.
    else if (this.phase === 'waiting' && this.isLoaded && lampOfRoom.isSteady && run.isShut && run.take(LOAD, true)) {
      this.phase = 'rising'
      lampOfRoom.hold(true)
    }
    if (this.phase === 'rising' && this.lift.isUp) this.phase = 'out'
    if (this.phase === 'out') {
      way.aim(1)
      if (way.value >= GATE_SHARE) run.leave(LOAD)
    } else if (this.phase === 'back' && slide.value === 0) {
      // The platform comes up for the table while it is still in front of the counter.
      const isReady = run.load === LOAD && this.lift.isUp
      if (run.load !== LOAD) run.take(LOAD, true)
      // The shade behind the table goes away before the table goes through it.
      if (host.brightness === 1) way.aim(isReady || way.value < GATE_SHARE ? 0 : GATE_SHARE)
      if (way.value === 0 && way.isAtRest) {
        this.phase = 'sinking'
        run.isSinking = true
      }
    } else if (this.phase === 'sinking' && run.winch.isShut) {
      run.leave(LOAD)
      this.phase = 'home'
    }
    if (before !== this.phase || load !== run.load) this.lift.wake()
    if (before !== this.phase && (this.phase === 'out' || this.phase === 'sinking')) playSound('slide-out', { weight: 0.8 })
    way.step(seconds)
    lamp.aim(Number(this.isNear))
    lamp.step(seconds)
    slide.aim(Number(this.isNear && this.picture !== null && this.swap === null && (lamp.value > LAMP_ON || slide.value > 0)))
    slide.step(seconds)
    this.aimGate()
    bars.step(seconds)
    this.setGate(mixGate(this.gateFrom, this.gateTo, bars.value))
    this.tellReady(this.isNear && this.swap === null && slide.value === Number(this.picture !== null) && bars.value === 1)
    this.update()
    if (before !== 'home' && this.phase === 'home') this.leave()
    return this.phase !== 'home' && !(this.isNear && this.swap === null && [lamp, slide, bars].every((each) => each.isAtRest))
  }

  private swapNow(isGlassEmpty: boolean) {
    const { swap } = this
    if (!swap || !isGlassEmpty) return
    this.swap = null
    swap()
  }

  private tellReady(isReady: boolean) {
    if (this.isReady === isReady) return
    this.isReady = isReady
    this.onReady(isReady)
  }

  /** The table is below the floor, so the can comes back to its lid. */
  private leave() {
    this.swapNow(true)
    this.lampOfRoom.hold(false)
    this.host.setBright(false)
    this.host.makeRoom(null)
    this.onHome()
  }

  /** For a reader who wants less motion: the table is there at once, and the lift has no work. */
  private jump(): boolean {
    const { host } = this
    const isOut = this.phase === 'waiting' || this.phase === 'rising' || this.phase === 'out'
    const wasHome = this.phase === 'home'
    if (isOut && !host.isAside) {
      // The papers of the can go back one after the other, each of them at once.
      this.phase = 'waiting'
      host.makeRoom(this)
      return true
    }
    this.lampOfRoom.hold(isOut)
    this.swapNow(true)
    this.lift.run.leave(LOAD)
    this.phase = isOut ? 'out' : 'home'
    this.way.jump(Number(isOut))
    this.lamp.jump(Number(isOut))
    this.slide.jump(Number(isOut && this.picture !== null))
    this.aimGate()
    this.bars.jump(1)
    this.setGate(this.gateTo)
    this.update()
    this.tellReady(isOut)
    host.setBright(false)
    if (!isOut && !wasHome) this.leave()
    return false
  }

  private update() {
    const { phase, lift, group } = this
    group.visible = phase !== 'home' && phase !== 'waiting'
    if (!group.visible) return
    const pose = this.isOnLift ? onLift(lift.place, lift.level) : onWay(this.way.value, lift.place, this.host.tablePlace(), this.wheelLeft)
    const { x, y, z, turn, scale } = pose
    this.host.setBright(phase !== 'out' || isBehindVeil(pose))
    group.position.set(x, y, z)
    group.scale.setScalar(scale)
    group.rotation.z = turn
    this.setGate(this.gate)
    this.placeSheet()
    this.shine()
    this.onMove()
  }

  private placeSheet() {
    const { sheet, picture, slide } = this
    sheet.visible = picture !== null && slide.value > 0
    if (!picture || !sheet.visible) return
    this.sheetPaint.map = picture.texture
    const { width, height } = pictureSize(picture.ratio)
    sheet.scale.set(width, height, 1)
    // On the glass, its shadow would be only in the thin air behind it.
    sheet.castShadow = slide.value < 1
    sheet.position.x = sheetPlace(picture.ratio, this.host.tablePlace().edge, slide.value)
    lightSheet(sheet.geometry, width, sheet.position.x)
  }

  private shine() {
    this.sheetLight.value.setScalar(PICTURE_DARK + (PICTURE_SHINE - PICTURE_DARK) * this.lamp.value)
    this.light.value.setScalar(DARK + (SHINE - DARK) * this.lamp.value)
  }

  /** The camera moved, so the place near the reader did too. */
  place() {
    this.update()
  }

  probe() {
    return { phase: this.phase, way: this.way.value, lamp: this.lamp.value }
  }

  dispose() {
    this.motor.stop(this.step)
    this.lift.onRide = () => undefined
    this.lift.run.leave(LOAD)
    this.lift.wake()
    // The can doesn't wait for a table that isn't there anymore.
    if (this.phase !== 'home') {
      this.phase = 'home'
      this.onHome = () => undefined
      this.leave()
    }
    for (const { parts } of Object.values(this.paints)) parts.geometry.dispose()
    for (const { geometry } of [this.glass, this.sheet, ...this.films]) geometry.dispose()
    for (const material of this.own) material.dispose()
  }
}
