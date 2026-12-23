import { readFileSync } from 'node:fs'

const SOURCE = new URL('../../services/gateway/src/main/kotlin/io/github/mr3zee/artlibrary/gateway/BrowserProtection.kt', import.meta.url)

/** The policy that the gateway sends with the page, from its source. */
export function pagePolicy(): string {
  const list = /PAGE_POLICY = listOf\(([^)]*)\)/.exec(readFileSync(SOURCE, 'utf8'))?.[1] ?? ''
  const directives = [...list.matchAll(/"([^"]+)"/g)].map(([, each]) => each)
  if (directives.length === 0) throw new Error('BrowserProtection.kt has no PAGE_POLICY.')
  return directives.join('; ')
}
