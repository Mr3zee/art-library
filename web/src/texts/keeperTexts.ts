import type { Messages } from './english.gen.ts'
import { keeperEnglish, type KeeperMessages } from './keeperEnglish.gen.ts'
import { addPatterns, write } from './texts.ts'

export { formats, writeDate } from './texts.ts'

type All = Messages & KeeperMessages

addPatterns(keeperEnglish)

/**
 * The text of a message, also of one of the keeper's side. Only files of that side import it, so its texts are in their late script. The `t` of
 * `texts.ts` doesn't know their names, and the compiler says so.
 */
export function t<Name extends keyof All>(name: Name, ...[values]: All[Name] extends null ? [] : [values: All[Name]]): string {
  return write(name, values)
}
