import type { Page } from '@playwright/test'

/** A word on a paper in front of the reader isn't smaller than this, in CSS pixels, from a window of 820 pixels on. */
export const LEAST_SIZE = 11

/** The words on the papers in front of the reader with their size on the window. A hidden word doesn't count. */
export const readSizes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.page *, .paper *')].flatMap((element) => {
      const isField = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      const text = isField ? element.value || element.placeholder : [...element.childNodes].flatMap((node) => (node instanceof Text ? [node.data] : [])).join('').trim()
      const layer = element.closest<HTMLElement>('.page, .paper')
      const isGone = !text || !layer || layer.inert || element.closest('.visually-hidden, .page-back, [data-ink], [hidden]') !== null
      if (isGone || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return []
      const scale = layer.getBoundingClientRect().width / Math.max(1, layer.offsetWidth)
      return [{ text: text.slice(0, 40), size: parseFloat(getComputedStyle(element).fontSize) * scale }]
    }),
  )

/**
 * The printed words and lines that go over another paper. The text of a paper is an element over the whole picture of the room, so a word or a
 * line in the box of a nearer paper is always visible on that paper, unless its own paper cuts it there. The boxes tell it without a picture.
 */
export const findInkOnOtherPapers = (page: Page) =>
  page.evaluate(() => {
    interface Box { left: number; top: number; right: number; bottom: number }
    const cut = (a: Box, b: Box): Box => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) })
    /** A part of a pixel is a rounding error, and a line of text has free space above and below its letters. */
    const isOver = (a: Box, b: Box, edge = 1.5) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > edge && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > edge
    const inks: { of: Element; text: string; box: Box }[] = []
    for (const element of document.querySelectorAll<HTMLElement>('.page *, .paper *')) {
      if (element.closest('.visually-hidden, .page-back, [data-ink], .stamp-wheel') || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      let seen: Box = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
      for (let parent: Element | null = element; parent; parent = parent.parentElement) if (getComputedStyle(parent).overflowY !== 'visible') seen = cut(seen, parent.getBoundingClientRect())
      const add = (text: string, box: Box) => {
        const shown = cut(box, seen)
        if (shown.right - shown.left > 1 && shown.bottom - shown.top > 0.5) inks.push({ of: element, text, box: shown })
      }
      for (const node of element.childNodes) {
        if (!(node instanceof Text) || !node.data.trim()) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        const size = parseFloat(getComputedStyle(element).fontSize)
        // The letters without the free space of the line.
        for (const { left, right, top, bottom } of range.getClientRects()) add(node.data.trim().slice(0, 30), { left, right, top: (top + bottom - size * 0.8) / 2, bottom: (top + bottom + size * 0.8) / 2 })
      }
      if (element.dataset['rules'] !== undefined) {
        const [line, box] = [parseFloat(getComputedStyle(element).lineHeight), element.getBoundingClientRect()]
        for (let y = box.top + line - (element.scrollTop % line); y <= box.bottom + 1; y += line) add('a printed line', { left: box.left, right: box.right, top: y - 2, bottom: y })
      }
    }
    const boxOf = (part: Element) => part.getBoundingClientRect()
    const problems: string[] = []
    const check = (upper: string, box: Box, below: (ink: Element) => boolean, toPaper = (ink: Box) => ink) => {
      for (const { of, text, box: ink } of inks) if (below(of) && isOver(toPaper(ink), box)) problems.push(`"${text}" is written over ${upper}`)
    }
    /** A tilted paper: the places on the window as places on the level paper. */
    const levelOf = (element: HTMLElement) => {
      const { left, top, width, height } = { left: element.offsetLeft, top: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight }
      const [x, y] = [left + width / 2, top + height / 2]
      const back = new DOMMatrix(getComputedStyle(element).transform).inverse()
      const toPaper = (ink: Box): Box => {
        const corners = [[ink.left, ink.top], [ink.right, ink.bottom]].map(([a = 0, b = 0]) => back.transformPoint({ x: a - x, y: b - y }))
        const [first, last] = [corners[0] ?? { x: 0, y: 0 }, corners[1] ?? { x: 0, y: 0 }]
        return { left: x + first.x, top: y + first.y, right: x + last.x, bottom: y + last.y }
      }
      return { box: { left, top, right: left + width, bottom: top + height }, toPaper }
    }
    const [corner, sheet, pocket] = ['.note-layer[data-state="in"] .note-corner', '.note-layer[data-state="out"] .note-sheet', '.page-pocket'].map((selector) => document.querySelector(selector))
    const isOn = (selector: string) => (ink: Element) => ink.closest(selector) !== null
    if (corner) check('the note in the pocket', boxOf(corner), isOn('.page-card'))
    if (pocket) check('the pocket', boxOf(pocket), isOn('.page-card, .page-title'))
    if (sheet) {
      check('the open note', boxOf(sheet), isOn('.page-card, .page-pocket'))
      // The page has a hole for the note. The edge of the note goes between two lines and not through the letters.
      const [note, title] = [boxOf(sheet), document.querySelector('.page-title')]
      if (title && getComputedStyle(title).clipPath === 'none') check('the open note', note, isOn('.page-title'))
      for (const { of, text, box } of inks) {
        if (!title?.contains(of) || box.right < note.left || box.left > note.right) continue
        for (const [name, y] of [['upper', note.top], ['lower', note.bottom]] as const) if (y > box.top + 1 && y < box.bottom - 1) problems.push(`The ${name} edge of the open note cuts "${text}"`)
      }
    }
    // The papers of the room, from the back to the front.
    const papers = window.room.engine.papers.all.filter(({ element }) => element.dataset['still'] === 'true')
    for (const paper of papers) {
      const name = paper.element.className
      const { box, toPaper } = levelOf(paper.element)
      check(name, box, (ink) => {
        const below = papers.find(({ element }) => element.contains(ink))
        return below ? below !== paper && below.depth < paper.depth : ink.closest('.page') !== null
      }, toPaper)
    }
    return [...new Set(problems)]
  })

/**
 * Looks at the words on papers: each one is complete, on its paper, above the slot of the desk, and not on another word.
 *
 * @param papers a CSS selector
 * @returns one sentence for each problem
 */
export const findCrowded = (page: Page, papers = '.desk-paper:not([inert])') =>
  page.evaluate((papers) => {
    const problems: string[] = []
    for (const paper of document.querySelectorAll<HTMLElement>(papers)) {
      const area = paper.getBoundingClientRect()
      const slot = paper.matches('.reader-card') ? (window.desk.slotLine ?? Infinity) : area.bottom
      const words: { text: string; of: Element; left: number; right: number; top: number; bottom: number }[] = []
      for (const element of paper.querySelectorAll<HTMLElement>('*')) {
        if (element.closest('.visually-hidden, .card-tab') || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
        if (element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0 && getComputedStyle(element).overflowX !== 'visible') problems.push(`"${element.textContent}" is cut.`)
        if (element.matches('.card-note') && element.scrollHeight > element.clientHeight + 3) problems.push(`The last lines of "${element.textContent}" are cut.`)
        for (const node of element.childNodes) {
          if (!(node instanceof Text) || !node.data.trim()) continue
          const range = document.createRange()
          range.selectNodeContents(node)
          const size = parseFloat(getComputedStyle(element).fontSize)
          // The letters without the free space of the line.
          for (const { left, right, top, bottom } of range.getClientRects()) words.push({ text: node.data.trim(), of: element, left, right, top: (top + bottom - size * 0.7) / 2, bottom: (top + bottom + size * 0.7) / 2 })
        }
      }
      words.forEach((word, index) => {
        if (word.left < area.left - 1 || word.right > area.right + 1 || word.top < area.top - 1 || word.bottom > slot + 1) problems.push(`"${word.text}" leaves its paper.`)
        for (const other of words.slice(index + 1)) {
          const isOver = Math.min(word.right, other.right) - Math.max(word.left, other.left) > 1.5 && Math.min(word.bottom, other.bottom) - Math.max(word.top, other.top) > 1.5
          if (isOver && word.of !== other.of) problems.push(`"${word.text}" is on "${other.text}".`)
        }
      })
    }
    return [...new Set(problems)]
  }, papers)
