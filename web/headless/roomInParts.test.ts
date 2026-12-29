import { advance, settle } from './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Body, RoomObject } from '../src/world/objects/RoomObject.ts'
import type { RoomDescription } from '../src/world/rooms/RoomDescription.ts'
import type { StandingRoom } from '../src/world/StandingRoom.ts'

const { createHeadlessRoom } = await import('./HeadlessRoom.ts')
const { allLetters } = await import('../src/world/hasNewLetter.ts')
const { roomObjectsOf } = await import('../src/world/objects/index.ts')
const { deliveryCard } = await import('../src/world/objects/DeliveryCard.ts')
const { Porter } = await import('../src/world/objects/Porter.ts')
const { trolley } = await import('../src/world/objects/TrolleyObject.ts')
const { ROOMS } = await import('../src/world/rooms/rooms.ts')

const FRAME_MS = 1000 / 60
/** More frames than the preparation of a room has parts. */
const MOST_FRAMES = 400

interface Step {
  name: string
  frame: number
}

/** The room of the films. It notes in which frame each of its large parts is built, printed, and released. */
async function watchedFilms(frameNow: () => number) {
  const { room } = (await ROOMS.find(({ id }) => id === 'films')?.load()) ?? {}
  assert.ok(room)
  const log = { built: [] as Step[], printed: [] as Step[], released: [] as string[] }
  const note = (list: Step[], name: string) => { list.push({ name, frame: frameNow() }) }
  const watched = <Objects extends object>(objects: Objects): Objects => Object.fromEntries(Object.entries(objects as Record<string, RoomObject>).map(([name, object]) => [name, {
    ...object,
    create: (parts: Parameters<RoomObject['create']>[0]): Body => {
      const body = object.create(parts)
      note(log.built, name)
      const { print } = body
      if (print) body.print = (density) => { note(log.printed, name); print.call(body, density) }
      const dispose = body.dispose.bind(body)
      body.dispose = () => { log.released.push(name); dispose() }
      return body
    },
  }])) as unknown as Objects
  const { items, furniture } = room
  const description: RoomDescription = {
    ...room,
    objects: watched(room.objects),
    friends: { ...room.friends, objects: watched(room.friends.objects) },
    items: {
      ...items,
      createMaterials: (...values) => { note(log.built, 'materials of the items'); return items.createMaterials(...values) },
      create: (parts) => { note(log.built, 'open item'); return items.create(parts) },
    },
    furniture: {
      ...furniture,
      cabinet: (...values) => { note(log.built, 'cabinet'); return furniture.cabinet(...values) },
      walls: (...values) => { note(log.built, 'walls'); return furniture.walls(...values) },
      boards: (...values) => { note(log.built, 'boards'); return furniture.boards(...values) },
    },
  }
  return { description, log }
}

/** A room of books at rest, and the work for the room of the films beside it. */
async function createBeside() {
  const room = await createHeadlessRoom(40)
  const { engine } = room
  room.takeSlip()
  await room.run(1)
  const reader = { isAtRest: true }
  Object.defineProperty(engine, 'isIdle', { get: () => reader.isAtRest })
  let frame = 0
  const films = await watchedFilms(() => frame)
  engine.setRow(['books', 'films'])
  const pass = async (isDone: () => boolean, most = MOST_FRAMES) => {
    for (let count = 0; count < most && !isDone(); count++) {
      frame++
      await advance(FRAME_MS)
      // The work of this frame ends before the next one.
      await settle()
    }
  }
  engine.prepareAhead(() => Promise.resolve(films.description))
  await pass(() => films.log.built.length > 0)
  return { room, engine, reader, films, pass }
}

const objectsWith = (description: RoomDescription) => Object.keys(roomObjectsOf(description))
const isEachAlone = (steps: readonly Step[]) => {
  const frames = steps.map(({ frame }) => frame)
  return new Set(frames).size === frames.length
}
const listed = (steps: readonly Step[]) => steps.map(({ name, frame }) => `${name} in ${String(frame)}`).join(', ')

void test('each large part of the next room has a task for itself, and so has the print of each object', async () => {
  const { engine, films: { description, log }, pass } = await createBeside()
  await pass(() => engine.isRoomReady('films'))
  assert.ok(engine.isRoomReady('films'))
  const names = log.built.map(({ name }) => name)
  for (const name of [...objectsWith(description), 'open item', 'cabinet', 'walls']) assert.equal(names.filter((each) => each === name).length, 1, `${name}: ${names.join(', ')}`)
  assert.ok(isEachAlone(log.built), listed(log.built))
  assert.ok(log.printed.length > 5, listed(log.printed))
  assert.ok(isEachAlone(log.printed), listed(log.printed))
  assert.ok(isEachAlone([...log.built, ...log.printed]), 'An object prints in the task that builds another one.')
})

void test('the change to a prepared room draws no text of its objects again', async () => {
  const { engine, films: { description, log }, pass } = await createBeside()
  await pass(() => engine.isRoomReady('films'))
  const before = log.printed.length
  await engine.enterRoom(description)
  assert.equal(engine.description, description)
  assert.deepEqual(log.printed.slice(before), [])
})

void test('letters that come after the print are on the things before the reader is there', async () => {
  const { room, engine, films: { description, log }, pass } = await createBeside()
  await pass(() => engine.isRoomReady('films'))
  const names = new Set(log.printed.map(({ name }) => name))
  log.printed.length = 0
  engine.lettersChanged(allLetters)
  await engine.enterRoom(description)
  await room.run(1)
  assert.deepEqual([...log.printed.map(({ name }) => name)].sort(), [...names].sort())
})

void test('the work stops between two parts while the reader acts, and it goes on later', async () => {
  const { engine, reader, films: { log }, pass } = await createBeside()
  reader.isAtRest = false
  await pass(() => false, 2)
  const before = log.built.length
  await pass(() => false, 120)
  assert.equal(log.built.length, before, listed(log.built))
  assert.ok(!engine.isRoomReady('films'))
  reader.isAtRest = true
  await pass(() => engine.isRoomReady('films'), 2 * MOST_FRAMES)
  assert.ok(engine.isRoomReady('films'))
})

void test('a room that nobody needs anymore releases the parts that are there', async () => {
  const { engine, films: { description, log }, pass } = await createBeside()
  const isObject = (name: string) => objectsWith(description).includes(name)
  await pass(() => log.built.filter(({ name }) => isObject(name)).length === 5)
  engine.setRow(['books'])
  await pass(() => false, 5)
  const built = log.built.map(({ name }) => name).filter(isObject)
  assert.equal(built.length, 5)
  assert.deepEqual([...log.released].sort(), [...built].sort())
})

/** What the room beside this one holds, also after the reader is there. */
const partOf = (owner: object | undefined | null, name: string): unknown => {
  assert.ok(owner)
  const part: unknown = Reflect.get(owner, name)
  assert.ok(part, name)
  return part
}
const roomAhead = (engine: object) => partOf(partOf(engine, 'ahead') as object, 'room') as StandingRoom

void test('the boards and the numbers for the shelves of the next room are there before the change', async () => {
  const { room, engine, films: { description }, pass } = await createBeside()
  const library = room.model.getSnapshot()
  engine.libraryOf = () => library
  await pass(() => engine.isRoomReady('films'))
  const next = roomAhead(engine)
  const { lever, wheel } = next.objects
  const before = [partOf(next, 'boards'), partOf(lever, 'sheet'), partOf(wheel, 'sheet')]
  engine.onRoom = () => { engine.arrange(library, []) }
  await engine.enterRoom(description)
  assert.ok(engine.plan.rows > 0, 'The library didn\'t come with the room.')
  const after = [partOf(Reflect.get(engine, 'standing') as object, 'boards'), partOf(engine.objects.lever, 'sheet'), partOf(engine.objects.wheel, 'sheet')]
  after.forEach((part, index) => { assert.ok(part === before[index], `Part ${String(index)} is new.`) })
})

void test('the first texts of the items start after the task that changes the room', async () => {
  const { room, engine, films: { description }, pass } = await createBeside()
  const books = engine.description
  await pass(() => engine.isRoomReady('films'))
  await engine.enterRoom(description)
  void engine.prepareRoom(books)
  await pass(() => engine.isRoomReady('books'))
  const { items: { field, atlas } } = roomAhead(engine)
  let paints = 0
  const paint = atlas.paint.bind(atlas)
  atlas.paint = (seconds) => { paints++; return paint(seconds) }
  field.comeInParts()
  let change = { paints: -1, isWithoutTexts: false }
  engine.onRoom = () => {
    engine.arrange(room.model.getSnapshot(), [])
    change = { paints, isWithoutTexts: field.isWithoutTexts }
  }
  await engine.enterRoom(books)
  // The way of the camera waits for the texts.
  assert.deepEqual(change, { paints: 0, isWithoutTexts: true })
  await pass(() => !field.isWithoutTexts)
  assert.ok(paints > 0)
  assert.ok(!field.isWithoutTexts)
})

void test('the trolley of the next room is built before the change', async () => {
  const { engine, films: { description }, pass } = await createBeside()
  const books = engine.description
  engine.addTrolley({ deliveryCard, trolley, Porter }, true)
  await pass(() => engine.isRoomReady('films'))
  await engine.enterRoom(description)
  void engine.prepareRoom(books)
  await pass(() => engine.isRoomReady('books'))
  const next = partOf(roomAhead(engine).objects, 'trolley')
  await engine.enterRoom(books)
  assert.ok(engine.objects.trolley === next)
})
