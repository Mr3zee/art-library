import { expect, type Page } from '@playwright/test'
import { press, rest } from './room.ts'

const PAPER_TEXT = '.page-card *, .page-title *, .page-pocket *, .note-layer *, .plate-layer *, .paper *'
const READABLE = 4.5
/** The floor for a crossed-out line. Its reader doesn't need it, and the open line has readable buttons. */
const FADED = 3

export async function turnLampOff(page: Page) {
  await press(page, 'lamp')
  await expect.poll(() => page.evaluate(() => window.room.isLampOn)).toBe(false)
  await rest(page)
}

interface Word {
  text: string
  /** The contrast of WCAG 2 between the word and its paper. */
  contrast: number
  opacity: number
  /** The word is on a crossed-out line. Its contrast is the one of the faded ink. */
  isFaded: boolean
  /** The light of the paper, from 0 to 1. */
  paper: number
}

/** The words with too little contrast, see `readWords`. */
export async function findPaleWords(page: Page, name: string) {
  return (await readWords(page)).flatMap(({ text, contrast, opacity, isFaded }) => (contrast < (isFaded ? FADED : READABLE) || opacity < 0.99 ? [`${name}: "${text}" has ${contrast.toFixed(2)}`] : []))
}

/**
 * The contrast of all words on the papers. The color of a word comes from its style, and the paper is the brightest usual color
 * of the pixels around it on a screenshot without the words.
 */
export async function readWords(page: Page): Promise<Word[]> {
  const texts = await page.evaluate((selector) => {
    const words = [...document.querySelectorAll<HTMLElement>(selector)].flatMap((element) => {
      const whole = element.getBoundingClientRect()
      // A long text is larger than the paper that shows it.
      const seen = element.closest('.note-rows, .packing-slip ul, .page-card ol, .friend-says:not(.friend-says *)')?.getBoundingClientRect() ?? whole
      const [left, top] = [Math.max(whole.left, seen.left), Math.max(whole.top, seen.top)]
      const box = { left, top, width: Math.min(whole.right, seen.right) - left, height: Math.min(whole.bottom, seen.bottom) - top }
      const isField = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      const own = isField ? element.value || element.placeholder : [...element.childNodes].filter((node) => node instanceof Text).map((node) => node.data).join('').trim()
      const style = getComputedStyle(element)
      if (!own || box.width < 4 || box.height < 4 || style.visibility === 'hidden' || element.closest('.visually-hidden')) return []
      const isHint = isField && element.value === ''
      const { color, opacity } = isHint ? getComputedStyle(element, '::placeholder') : style
      return [{ text: own.slice(0, 30), color, opacity: Number(opacity), fade: Number(getComputedStyle(element.closest('.crossed-ink') ?? document.body).opacity), isFaded: element.closest('.crossed-ink') !== null, box: { left: box.left, top: box.top, width: box.width, height: box.height } }]
    })
    const hidden = document.createElement('style')
    hidden.id = 'no-words'
    // The papers are on the canvas. `visibility` would take the focus from a field, and an empty label closes without the focus.
    hidden.textContent = '.page, .paper { opacity: 0 !important; transition: none !important }'
    document.head.append(hidden)
    // Under another paper, the 3D scene has a picture of the words. In a small box, its ink would count as the paper.
    const { engine } = window.room
    const inks = [engine.materials.ink.uInk, engine.materials.noteInk.uInk, ...engine.materials.plateInks.map((ink) => ink.uInk)]
    const pictures = inks.map((ink) => ink.value)
    for (const ink of inks) ink.value = null
    engine.changeShadows()
    Object.assign(window, {
      showInk: () => {
        for (const [index, ink] of inks.entries()) ink.value = pictures[index] ?? null
        engine.changeShadows()
      },
    })
    return words
  }, PAPER_TEXT)
  await rest(page)
  const image = (await page.screenshot({ scale: 'css' })).toString('base64')
  return page.evaluate(
    async ({ image, texts }) => {
      document.querySelector('#no-words')?.remove()
      ;(Reflect.get(window, 'showInk') as () => void)()
      const picture = new Image()
      picture.src = `data:image/png;base64,${image}`
      await picture.decode()
      const canvas = document.createElement('canvas')
      canvas.width = picture.width
      canvas.height = picture.height
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('There is no canvas.')
      context.drawImage(picture, 0, 0)
      const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
      const luminance = (red: number, green: number, blue: number) => 0.2126 * linear(red / 255) + 0.7152 * linear(green / 255) + 0.0722 * linear(blue / 255)
      return texts.map(({ text, color, opacity, fade, isFaded, box }) => {
        const [red = 0, green = 0, blue = 0] = (color.match(/[\d.]+/g) ?? []).map(Number)
        const { data } = context.getImageData(box.left, box.top, Math.max(1, box.width), Math.max(1, box.height))
        const tones: { light: number; at: number }[] = []
        for (let at = 0; at < data.length; at += 4) tones.push({ light: luminance(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0), at })
        tones.sort((a, b) => a.light - b.light)
        const { light: paper, at: usual } = tones[Math.floor(tones.length / 2)] ?? { light: 0, at: 0 }
        // The browser mixes the faded ink with the paper.
        const mixed = (value: number, channel: number) => value * fade + (data[usual + channel] ?? 0) * (1 - fade)
        const ink = luminance(mixed(red, 0), mixed(green, 1), mixed(blue, 2))
        const contrast = (Math.max(paper, ink) + 0.05) / (Math.min(paper, ink) + 0.05)
        return { text, contrast, opacity, isFaded, paper }
      })
    },
    { image, texts },
  )
}

/**
 * The contrast of a paper whose words are a part of the 3D scene. The paper is the usual color of its pixels, and the ink is the darkest part
 * of them. The edge of a thin letter is paler than its ink, so the real contrast is a little better. Use it with two pixels for each CSS pixel.
 *
 * @param isTape the letters are lighter than the ground
 */
export async function readSheet(page: Page, clip: { x: number; y: number; width: number; height: number }, isTape = false) {
  const image = (await page.screenshot({ clip })).toString('base64')
  return page.evaluate(async ([image, isTape]) => {
    const picture = new Image()
    picture.src = `data:image/png;base64,${image}`
    await picture.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height })
    const context = canvas.getContext('2d')
    if (!context) throw new Error('There is no canvas.')
    context.drawImage(picture, 0, 0)
    const { data } = context.getImageData(0, 0, picture.width, picture.height)
    const linear = (value = 0) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)
    const tones = Array.from({ length: data.length / 4 }, (_, at) => 0.2126 * linear(data[at * 4]) + 0.7152 * linear(data[at * 4 + 1]) + 0.0722 * linear(data[at * 4 + 2])).sort((a, b) => a - b)
    const [ink = 0, paper = 0] = [tones[Math.floor(tones.length * (isTape ? 0.99 : 0.01))], tones[Math.floor(tones.length / 2)]]
    return { contrast: (Math.max(ink, paper) + 0.05) / (Math.min(ink, paper) + 0.05), paper }
  }, [image, isTape] as const)
}
