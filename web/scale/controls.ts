import { expect, type Page } from '@playwright/test'

/** The controls of the open item and of the papers over it that a press on their center doesn't reach, with the thing that is there instead. */
const blockedControls = (page: Page) => page.evaluate(() => {
  const controls = [...document.querySelectorAll<HTMLElement>(':is(.page, .paper) :is(button, input, textarea, [role="img"].bookplate)')]
    .filter((each) => !each.closest('[inert]') && each.checkVisibility({ visibilityProperty: true }) && each.getBoundingClientRect().width > 0)
    // In the room, only the keyboard reaches "Put back". The plate of the crate takes no press.
    .filter((each) => each.matches('.bookplate') || getComputedStyle(each).pointerEvents !== 'none')
  const names: string[] = []
  const blocked: string[] = []
  for (const control of controls) {
    const label = control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement ? control.labels?.[0] : null
    const name = (control.getAttribute('aria-label') ?? (label ?? control).textContent).trim()
    names.push(name)
    control.scrollIntoView({ block: 'nearest' })
    const { left, top, width, height } = control.getBoundingClientRect()
    // The plate of the crate lets a press through, so the page is there. No other control can be.
    const hit = document.elementFromPoint(left + width / 2, top + height / 2)
    // The rings of a season are on its row, and the rest of the row is free.
    const isRow = control.matches('.strip-row') && control.closest('li')?.contains(hit) === true
    const isFree = isRow || (control.matches('div') ? !hit?.closest('button, input, textarea') : !!hit && control.contains(hit))
    if (!isFree) blocked.push(`${name}: ${hit?.outerHTML.slice(0, 90) ?? 'nothing'}`)
  }
  return { names, blocked }
})

/** Checks that a press on the center of each button and each field reaches it. @param expected the names of some controls that must be there */
export async function expectFreeControls(page: Page, when: string, ...expected: (string | RegExp)[]) {
  const { names, blocked } = await blockedControls(page)
  expect.soft(blocked, when).toEqual([])
  for (const name of expected) expect.soft(names, when).toContainEqual(expect.stringMatching(name))
}
