import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const here = (name: string) => fileURLToPath(new URL(name, import.meta.url))

/** The modules of the book room that the spike replaces. Each new module has the exports of the old one. */
const MODULES: Record<string, string> = {
  'caseGeometry.ts': here('canGeometry.ts'),
  'BookInstances.ts': here('CanInstances.ts'),
  'paintSpine.ts': here('paintBand.ts'),
  'bookMaterial.ts': here('canMaterial.ts'),
  'furniture.ts': here('cabinet.ts'),
}

/** The sizes come from the Kotlin client and from the design file. So the real layout puts the cans on the boards. */
const TEXTS: [file: RegExp, from: string, to: string][] = [
  [/art-library-client\.mjs$/, 'spaceMm = spaceMm === VOID ? 268 : spaceMm;', 'spaceMm = spaceMm === VOID ? 205 : spaceMm;'],
  [/art-library-shared-domain\.mjs$/, 'constructor(thicknessMm, heightMm, widthMm, spineColor, textColor, binding, ornament, typeface, authorFirst, variation) {', `constructor(thicknessMm, heightMm, widthMm, spineColor, textColor, binding, ornament, typeface, authorFirst, variation) {
    if (widthMm !== 184) { thicknessMm = thicknessMm < 18 ? 19 : thicknessMm < 40 ? 22 : 27; heightMm = 184; widthMm = 184; binding = BookBinding$PAPER$getInstance(); }`],
  // The film cabinet has the outer size of the bookcase, and the base is higher because the rows are lower.
  [/warm-study\.design\.json$/, '"size.base": 54,', '"size.base": 180,'],
  [/design\/schema\.ts$/, "'size.base': number('mm', 24, 90),", "'size.base': number('mm', 24, 200),"],
]

export function swapBooksForCans(): Plugin {
  const done = new Set<RegExp>()
  return {
    name: 'swap-books-for-cans',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !/\/web\/src\//.test(importer)) return null
      return MODULES[source.split('/').at(-1) ?? ''] ?? null
    },
    transform(code, id) {
      const rule = TEXTS.find(([file]) => file.test(id.split('?')[0] ?? ''))
      if (!rule) return null
      const [file, from, to] = rule
      if (!code.includes(from)) throw new Error(`The text for ${String(file)} changed: compare it with swap.ts.`)
      done.add(file)
      return { code: code.replace(from, to), map: null }
    },
    buildEnd(error) {
      if (!error && done.size !== TEXTS.length) throw new Error('A size of the cans was not set.')
    },
  }
}
