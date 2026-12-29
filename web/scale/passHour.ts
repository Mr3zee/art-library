import type { Page } from '@playwright/test'

/** The clock of the computer and of the demo goes on by an hour, and the reader looks at the page again. */
export const passHour = (page: Page) => page.evaluate(() => {
  const Before = Date
  window.Date = new Proxy(Before, {
    construct: (target, values: unknown[]) => Reflect.construct(target, values.length > 0 ? values : [Before.now() + 61 * 60_000]) as object,
    get: (target, name) => (name === 'now' ? () => Before.now() + 61 * 60_000 : (Reflect.get(target, name) as unknown)),
  })
  document.dispatchEvent(new Event('visibilitychange'))
})
