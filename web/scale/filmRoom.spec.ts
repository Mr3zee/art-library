import { expect, type Page } from '@playwright/test'
import type { Box3, InstancedMesh, Mesh, Object3D } from 'three'
import { readSheet, turnLampOff } from './contrast.ts'
import { budgetsOf, expectFramesInBudgets } from './frameBudgets.ts'
import { installRecorder, record } from './recorder.ts'
import { labelOf, logDifference, NIGHTLY, objectOf, open, pass, press, rest, restTexts, slip, START_LIMIT, test } from './room.ts'
import { expectSolid } from './watch.ts'

/** Any object of the scene. Only a mesh has a shape and a material. */
type Shown = Object3D & Partial<Pick<Mesh, 'geometry' | 'material'> & Pick<InstancedMesh, 'getMatrixAt'>>

/** No user can reach this room yet. Only the demo has the address, see `src/world/rooms/rooms.ts`. */
async function openFilms(page: Page, options = 'books=2000') {
  await page.goto(`/?room=films&${options}`)
  await page.waitForFunction(() => 'room' in window, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
}

const roomOf = (page: Page) => page.evaluate(() => window.room.engine.description.id)
/** The largest difference between the picture on the screen and a complete new one, from 0 to 255. */
const difference = async (page: Page) => logDifference(await page.evaluate(() => window.room.engine.comparePicture())).most

/** The most that the room costs at rest, with the projector. The room of the books has 144. */
const DRAW_CALLS_AT_REST = 160

/** The motions of the things of this room, in an order that works. `films.spec.ts` has the ones of the cans. */
const MOTIONS: { name: string; start: (page: Page) => Promise<void> }[] = [
  { name: 'the lever', start: (page) => press(page, 'lever') },
  { name: 'the wheel over the cabinet', start: async (page) => { await page.mouse.move(400, 300); for (let count = 0; count < 6; count++) await page.mouse.wheel(0, 120) } },
  { name: 'the lamp goes off', start: (page) => press(page, 'lamp') },
  { name: 'the lamp goes on', start: (page) => press(page, 'lamp') },
  { name: 'the sounds go off', start: (page) => press(page, 'bell') },
  { name: 'the sounds come back', start: (page) => press(page, 'bell') },
  { name: 'a label comes', start: async (page) => { await page.evaluate(() => { window.room.engine.travels.bookcase.goTo(0) }); await rest(page); await press(page, await labelOf(page, 'Mixed')); await expect(page.locator('.label-editor input')).toBeFocused() } },
  { name: 'the label gets a new name', start: async (page) => { await page.locator('.label-editor input').fill('Westerns'); await page.keyboard.press('Enter') } },
  { name: 'the duster comes to the hand', start: async (page) => { await press(page, 'duster'); await page.mouse.move(300, 260, { steps: 8 }) } },
  { name: 'the duster goes back', start: (page) => page.keyboard.press('Escape') },
  { name: 'the phone rings and the card comes', start: (page) => press(page, 'desk-call') },
  { name: 'the card goes back', start: (page) => page.keyboard.press('Escape') },
]

test('the film room keeps its budgets at rest and in each motion', { tag: NIGHTLY }, async ({ page }) => {
  await openFilms(page)
  await restTexts(page)
  expect(await roomOf(page)).toBe('films')
  const atRest = await page.evaluate(() => {
    window.room.engine.takePicture()
    return { ...window.room.stats }
  })
  const budgets = await budgetsOf(page)
  if (process.env['BUDGET_LOG']) console.log('at rest', atRest)
  expect.soft(atRest.drawCalls).toBeLessThanOrEqual(DRAW_CALLS_AT_REST)
  for (const key of ['lights', 'textures', 'textBytes', 'triangles'] as const) expect.soft(atRest[key], key).toBeLessThanOrEqual(budgets[key])
  await installRecorder(page)
  for (const { name, start } of MOTIONS) {
    const { frames } = await record(page, () => start(page), rest)
    expect(frames.length, `The motion "${name}" drew no frames.`).toBeGreaterThan(0)
    expectFramesInBudgets(name, frames, budgets)
    expect.soft(await page.evaluate(() => window.room.stats.textures), `${name}: textures`).toBeLessThanOrEqual(budgets.textures)
  }
})

test('nothing in the film room goes through another thing, and the kept picture stays right', { tag: NIGHTLY }, async ({ page }) => {
  await openFilms(page)
  await restTexts(page)
  for (const { name, start } of MOTIONS) {
    await expectSolid(page, name, () => start(page))
    await page.mouse.move(3, 3)
    await rest(page)
    await restTexts(page)
    expect.soft(await difference(page), `After "${name}", the picture on the screen is not the room.`).toBeLessThanOrEqual(1)
  }
  await expect(page.locator('[data-object^="label "]').first()).toContainText('Westerns')
})

test('the film room draws no frames at rest', async ({ page }) => {
  await openFilms(page, '')
  await page.mouse.move(3, 3)
  await rest(page)
  await restTexts(page)
  const frames = await page.evaluate(() => window.room.frames)
  await pass(page, 10_000)
  expect(await page.evaluate(() => window.room.frames)).toBe(frames)
})

test('the lever moves the boards of the film room with their cans, and its film and its pointer go with them', async ({ page }) => {
  await openFilms(page)
  const read = () => page.evaluate(() => {
    const { engine, scroll, books } = window.room
    const parts: number[] = []
    engine.objects.lever.group.traverse(({ position }) => parts.push(Math.round(position.y * 100) / 100))
    return { place: scroll.bookcase / scroll.row, parts, can: books.find(({ mode, area }) => mode === 'shelf' && area === 'bookcase')?.y ?? 0, row: scroll.row }
  })
  const before = await read()
  await press(page, 'lever')
  await rest(page)
  const after = await read()
  expect(after.place).toBeGreaterThan(before.place)
  // The pointer goes down from the upper end of its scale.
  expect(after.parts).not.toEqual(before.parts)
  expect((after.can - before.can) / before.row).toBeCloseTo(after.place - before.place, 3)
})

test('the keyboard reaches each thing of the film room in the order of the roles', async ({ page, browserName }) => {
  await openFilms(page, '')
  const names: string[] = []
  await page.locator('[data-object="lever"]').focus()
  for (let count = 0; count < 24; count++) {
    names.push(await page.evaluate(() => document.activeElement?.getAttribute('data-object')?.replace(/^label .*/, 'label').replace(/^drawer-.*/, 'drawer') ?? ''))
    // Safari goes to a button only with the Option key.
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab')
  }
  expect(names.filter((name, index) => name !== '' && name !== names[index - 1])).toEqual(['lever', 'crank', 'lamp', 'bell', 'duster', 'drawer', 'label', 'spare', 'crate-ring', 'desk-call', 'friends', 'way-left'])
  await page.locator('[data-object="lamp"]').focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => window.room.isLampOn)).toBe(false)
  await rest(page)
})

test('the shelves of the film room have the names from the library of the films', async ({ page }) => {
  await openFilms(page, '')
  const labels = page.locator('[data-object^="label "]')
  await expect(labels).toHaveText([/Label of the shelf Late shows/, /Label of the shelf Long evenings/])
  // A new name goes to the same library.
  await press(page, await labelOf(page, 'Late shows'))
  await page.getByRole('textbox').fill('After midnight')
  await page.keyboard.press('Enter')
  await expect(labels).toHaveText([/Label of the shelf After midnight/, /Label of the shelf Long evenings/])
  await rest(page)
})

for (const room of ['books', 'films'] as const) {
  test(`the label in front of the reader has the holder of its room, ${room}`, async ({ page }) => {
    await page.goto(`/?room=${room}`)
    await rest(page)
    await press(page, await labelOf(page, room === 'books' ? 'Ideas' : 'Late shows'))
    await rest(page)
    const holders = await page.evaluate(() => {
      const { engine } = window.room
      const near: number[] = []
      engine.root.traverseVisible(({ geometry, material }: Shown) => {
        // The corners after the drawn ones are only for the shadow.
        if (geometry && material === engine.materials.holder) near.push(Math.min(geometry.drawRange.count, geometry.getIndex()?.count ?? geometry.getAttribute('position').count))
      })
      const own = engine.description.look.label.holder()
      const count = own.getIndex()?.count ?? own.getAttribute('position').count
      own.dispose()
      return { near, count }
    })
    // The two spare holders on the wall are one drawing while nobody lifts one. The other one is in front of the reader.
    expect(holders.near).toEqual([2 * holders.count, holders.count])
  })
}

/** The papers and the tapes of the room that no other thing covers, by the name of their material. */
const TEXTS = { bellCard: 'deskBell', waySign: 'waySign', sign: 'sign', spareLabel: 'spareLabel', drawerLabel: 'drawers' } as const
/** The least contrast of a word. At night the room is dark, and the signs of the first room have from 1.5 to 2.2 there. */
const CONTRAST = { day: 4.5, night: 1.45 }

for (const language of ['', 'language=test']) {
  test.describe(`with "${language}"`, () => {
    test.use({ deviceScaleFactor: 2 })
    test(`all words of the film room are readable by day and at night, with "${language}"`, { tag: NIGHTLY }, async ({ page }) => {
      await openFilms(page, language)
      await restTexts(page)
      for (const time of ['day', 'night'] as const) {
        if (time === 'night') await turnLampOff(page)
        await page.mouse.move(3, 3)
        await rest(page)
        const clips = await page.evaluate((texts) => {
          const { engine } = window.room
          const { camera } = engine.rig
          return Object.entries(texts).flatMap(([material, role]) => {
            const found: { name: string; x: number; y: number; width: number; height: number }[] = []
            engine.objects[role].group.traverseVisible((mesh: Shown) => {
              if (!mesh.geometry || mesh.material !== Reflect.get(engine.materials, material)) return
              mesh.geometry.computeBoundingBox()
              // The digits on the dial of the phone are in one mesh with its sign.
              const box = (mesh.geometry.userData['words'] as Box3 | undefined) ?? mesh.geometry.boundingBox
              const place = mesh.matrixWorld.clone()
              // The last drawer has the longest text.
              if (mesh.count !== undefined && mesh.getMatrixAt) {
                mesh.getMatrixAt(mesh.count - 1, place)
                place.premultiply(mesh.matrixWorld)
              }
              if (!box) return
              const [low, high] = [box.min, box.max].map((corner) => corner.clone().applyMatrix4(place).project(camera))
              if (!low || !high) return
              const [left, right, top, bottom] = [((low.x + 1) / 2) * innerWidth, ((high.x + 1) / 2) * innerWidth, ((1 - high.y) / 2) * innerHeight, ((1 - low.y) / 2) * innerHeight]
              // The second sign to the books is on the column, outside of the window.
              if (left > 0 && right < innerWidth && right - left > 20 && right - left < 300) found.push({ name: role, x: left + 2, y: top + 1, width: right - left - 4, height: bottom - top - 2 })
            })
            return found
          })
        }, TEXTS)
        expect(new Set(clips.map(({ name }) => name)).size, 'The test sees the texts.').toBeGreaterThanOrEqual(4)
        const label = await objectOf(page, await labelOf(page, 'Late shows'))
        for (const { name, ...clip } of [...clips, { name: 'label', x: label.x - 34, y: label.y - 5, width: 68, height: 10 }]) {
          const { contrast } = await readSheet(page, clip, name !== 'spareLabel')
          if (process.env['BUDGET_LOG']) console.log(time, language, name, contrast.toFixed(2), JSON.stringify(clip))
          expect.soft(contrast, `${time}: ${name}`).toBeGreaterThan(CONTRAST[time])
        }
      }
    })
  })
}

test('no paper of a picture with texts paints over the end of the tape beside it', async ({ page }) => {
  await openFilms(page)
  await restTexts(page)
  const colors = await page.evaluate(() => {
    const { objects, materials } = window.room.engine
    // The words of the telephone are in the picture of the television set. The label is the first paper of their mesh.
    const { label } = objects.deskBell as unknown as { label: Mesh }
    const image = materials.bellCard.map?.image as HTMLCanvasElement
    const rect = label.geometry.getAttribute('pictureRect')
    const [x, y, width, height] = [rect.getX(0), rect.getY(0), rect.getZ(0), rect.getW(0)]
    const middle = Math.round((1 - y - height / 2) * image.height)
    // The ground of the tape near its left end, and the last complete pixel of its right end.
    return [x * image.width + 4, (x + width) * image.width - 1].map((left) => [...(image.getContext('2d')?.getImageData(Math.floor(left), middle, 1, 1).data ?? [])])
  })
  expect(colors[0]).toHaveLength(4)
  expect(colors[1]).toEqual(colors[0])
})

test('a new size of the window moves only the camera of the film room', { tag: NIGHTLY }, async ({ page }) => {
  await openFilms(page)
  await restTexts(page)
  // The graphics card gets a part when the camera sees it for the first time. The projector is outside of the view, and the camera can pass it on
  // its way to a new size. So one picture without that rule sends all parts before.
  await page.evaluate(() => {
    const { engine } = window.room
    if (!engine.stage) throw new Error('The room has no stage.')
    const culled: { frustumCulled: boolean }[] = []
    engine.stage.traverse((object) => {
      if (!object.frustumCulled) return
      object.frustumCulled = false
      culled.push(object)
    })
    engine.takePicture()
    for (const object of culled) object.frustumCulled = true
  })
  const before = await page.evaluate(() => ({ ...window.room.stats }))
  for (const [width, height] of [[1440, 900], [1920, 1080], [820, 600], [390, 844], [1150, 650]] as const) {
    await page.setViewportSize({ width, height })
    await rest(page)
    const { textures, geometries, builds } = await page.evaluate(() => window.room.stats)
    expect({ textures, geometries, builds }, `${String(width)} × ${String(height)}`).toEqual({ textures: before.textures, geometries: before.geometries, builds: before.builds })
    expect(await difference(page), `${String(width)} × ${String(height)}`).toBeLessThanOrEqual(1)
  }
})

test('nothing loads the film room for a reader without films', async ({ page }) => {
  const scripts: string[] = []
  page.on('request', (request) => scripts.push(new URL(request.url()).pathname))
  await open(page, 0, 0, { wings: 'BOOKS' })
  // The late scripts come one after the other, while the room is at rest.
  await expect.poll(() => scripts.some((script) => /\/BookPages-/.test(script)), { timeout: START_LIMIT }).toBe(true)
  await rest(page)
  await page.waitForTimeout(500)
  expect(await roomOf(page)).toBe('books')
  expect(scripts.filter((script) => /\/filmRoom-/.test(script))).toEqual([])
})

test.describe('the curtain', () => {
  // The lift is a motion of the browser itself.
  test.use({ clock: 'real' })
  const progress = (page: Page) => page.evaluate(() => Number(document.getElementById('first')?.style.getPropertyValue('--first-progress')))
  const lamps = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.first-lamp')].map((lamp) => Number(getComputedStyle(lamp, '::after').opacity)))

  test('the curtain is there before the scripts, and nothing on it moves', async ({ page }) => {
    await page.route(/\/assets\/index-.*\.js$/, (route) => route.abort())
    await page.goto('/?room=films')
    await expect(page.locator('.first-curtain > .first-fold')).toHaveCount(12)
    // The title has a part on each fold.
    await expect(page.locator('.first-words > .first-fold')).toHaveCount(12)
    await expect(page.locator('.first-pelmet')).toBeVisible()
    for (const slats of await page.locator('.first-band').all()) await expect(slats).toBeHidden()
    expect(await lamps(page)).toEqual(Array.from({ length: 12 }, () => 0))
    // Only the time limit of the paper runs.
    expect(await page.evaluate(() => document.getAnimations().map(({ effect }) => (effect instanceof KeyframeEffect ? effect.target?.className : '')))).toEqual(['first-note'])
    await page.goto('/')
    await expect(page.locator('.first-curtain')).toBeHidden()
    await expect(page.locator('.first-band').first()).toBeVisible()
  })

  test('the curtain has a lamp for each twelfth of the load', async ({ page }) => {
    // The longest hold: on a busy machine, a short one ends before the room is ready, and the curtain goes up.
    await page.goto('/?room=films&hold=60000')
    await expect.poll(() => progress(page), { timeout: START_LIMIT }).toBe(0.85)
    // The lamps go on one after the other, and the last one is as bright as its part of the load.
    await expect.poll(async () => (await lamps(page)).reduce((sum, lamp) => sum + lamp, 0)).toBeCloseTo(0.85 * 12, 1)
    const lit = await lamps(page)
    expect(lit.slice(0, 10)).toEqual(Array.from({ length: 10 }, () => 1))
    expect(lit[10]).toBeCloseTo(0.2, 1)
    expect(lit[11]).toBe(0)
  })

  test('with the calm setting, the curtain fades at its place', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => {
      const motions: string[] = []
      Object.assign(window, { curtainMotions: motions })
      const animate = Reflect.get(Element.prototype, 'animate')
      Element.prototype.animate = function (this: Element, frames, options) {
        if (this.matches('.first-fold, .first-pelmet, #first')) motions.push(`${this.id || this.className}: ${Object.keys(frames ?? {}).join()}`)
        return animate.call(this, frames, options)
      }
    })
    await page.goto('/?room=films')
    await expect(page.locator('#first')).toHaveCount(0, { timeout: START_LIMIT })
    expect(await page.evaluate(() => Reflect.get(window, 'curtainMotions') as string[])).toEqual(['first: opacity'])
  })

  test('the curtain covers the room up to its hem and goes out completely, as cloth', async ({ page }) => {
    await page.addInitScript(() => {
      const lifts: Animation[] = []
      Object.assign(window, { lifts })
      const animate = Reflect.get(Element.prototype, 'animate')
      Element.prototype.animate = function (this: Element, frames, options) {
        const motion = animate.call(this, frames, options)
        if (this.matches('.first-fold, .first-pelmet, #first')) {
          motion.pause()
          lifts.push(motion)
        }
        return motion
      }
    })
    await page.goto('/?room=films')
    await page.waitForFunction(() => (Reflect.get(window, 'lifts') as Animation[]).length >= 25, null, { timeout: START_LIMIT })
    const report = await page.evaluate(() => {
      const lifts = Reflect.get(window, 'lifts') as Animation[]
      const folds = [...document.querySelectorAll<HTMLElement>('.first-curtain > .first-fold')]
      const words = [...document.querySelectorAll<HTMLElement>('.first-words > .first-fold')]
      const end = Math.max(...lifts.map((lift) => Number(lift.effect?.getComputedTiming().endTime)))
      const holes: string[] = []
      const hems: number[] = []
      const loose: number[] = []
      let step = 0
      let wave = 0
      for (let moment = 0; moment <= 60; moment++) {
        for (const lift of lifts) lift.currentTime = (end * moment) / 60
        // The hem at the two seams of each fold.
        const width = innerWidth / 12
        const sides = folds.map((fold) => {
          const matrix = new DOMMatrix(getComputedStyle(fold).transform)
          // The seams are the sides of the fold at the height of its axis, and they move to the side too. The fold leans, so a corner of its hem
          // slides along the hem under the next fold. The hem has one line when both folds have the same height at the seam.
          const pivot = parseFloat(getComputedStyle(fold).transformOrigin.split(' ')[1] ?? '')
          const below = fold.offsetHeight - pivot
          const heightAt = (x: number) => pivot + matrix.b * ((x - matrix.c * below - matrix.e) / matrix.a) + matrix.d * below + matrix.f
          const [from, to] = [matrix.e - (matrix.a * width) / 2, matrix.e + (matrix.a * width) / 2]
          const middle = fold.offsetLeft + fold.offsetWidth / 2
          return { left: heightAt(from), right: heightAt(to), leftX: middle + from, rightX: middle + to }
        })
        sides.forEach(({ left, leftX }, index) => {
          const before = sides[index - 1]
          if (before) step = Math.max(step, Math.hypot(left - before.right, leftX - before.rightX))
        })
        // Each part of the title lies on its fold.
        if (words.some((word, index) => getComputedStyle(word).transform !== getComputedStyle(folds[index] ?? word).transform)) loose.push(moment)
        const lowest = Math.min(...sides.flatMap(({ left, right }) => [left, right]))
        wave = Math.max(wave, Math.max(...sides.flatMap(({ left, right }) => [left, right])) - lowest)
        hems.push(Math.max(...sides.flatMap(({ left, right }) => [left, right])))
        // The two edges of the window, and both sides of each seam.
        const columns = [0, innerWidth - 1, ...Array.from({ length: 11 }, (_, index) => (index + 1) * width).flatMap((x) => [x - 1, x, x + 1])]
        for (const x of columns) {
          for (let y = 1; y < Math.min(innerHeight, lowest - 2); y += 24) if (!document.elementFromPoint(x, y)?.closest('.first-curtain')) holes.push(`${String(Math.round(x))}, ${String(y)} at ${String(moment)}`)
        }
      }
      return { holes, hems, loose, step, wave, height: innerHeight, pelmet: document.querySelector('.first-pelmet')?.getBoundingClientRect().bottom ?? 1, count: lifts.length }
    })
    expect(report.holes).toEqual([])
    expect(report.count).toBe(25)
    expect(report.loose, 'The title moves on its own.').toEqual([])
    expect(report.step, 'The hem has a step between two folds.').toBeLessThan(1)
    expect(report.wave, 'The curtain makes a wave.').toBeGreaterThan(20)
    expect(report.hems[0]).toBeCloseTo(report.height, 0)
    expect(report.hems.at(-1)).toBeLessThan(0)
    // The gold line of the pelmet has a shadow of 46 px.
    expect(report.pelmet).toBeLessThan(-46)
    await page.evaluate(() => { for (const lift of Reflect.get(window, 'lifts') as Animation[]) lift.play() })
    await rest(page)
    await expect(page.locator('#first')).toHaveCount(0)
  })
})

test.describe('with a clock that skips the wait', () => {
  test.use({ clock: 'counted' })
  test('the slip about a failed save works in the film room, and it has no time limit there', { tag: NIGHTLY }, async ({ page }) => {
    // The shelves of the films, not the ones of the books.
    await openFilms(page, '')
    expect(await roomOf(page)).toBe('films')
    const labels = page.locator('[data-object^="label "]')
    const names = await labels.evaluateAll((all) => all.map((each) => each.textContent))
    expect(names.length).toBeGreaterThan(1)
    await labels.first().press('Enter')
    await page.getByRole('button', { name: 'Later' }).focus()
    await page.evaluate(() => { window.room.failNextChange() })
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await expect(slip(page)).toHaveAttribute('data-still', 'true')
    await rest(page)
    await pass(page, 600_000)
    await expect(slip(page)).toHaveAttribute('data-still', 'true')
    expect(await labels.evaluateAll((all) => all.map((each) => each.textContent))).toEqual(names)
    await slip(page).getByRole('button', { name: 'Try again' }).click()
    await expect(slip(page)).toHaveCount(0)
    await expect.poll(() => labels.evaluateAll((all) => all.map((each) => each.textContent))).not.toEqual(names)
  })
})
