import { testLanguage } from './testLanguage.gen.ts'
import { setPatterns } from './texts.ts'

/** Shows each text of the catalog with accents, longer, and in brackets. Only the demo loads this file. */
export function speakTestLanguage() {
  setPatterns(testLanguage)
}
