import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'vite'
import { fontFamilies } from './src/design/fonts.ts'

/**
 * The most that the font files of a library have, in thousands of bytes, about 2 percent above the size of today. The browser loads the files of a
 * script only for a library with its letters, and all fonts load at once, see `src/design/letters.ts`. The shutter waits for them.
 * The italic Latin letters come later, with the first open book.
 */
const LIMITS: { library: string; text: string; most: number; hasItalic?: true }[] = [
  { library: 'Latin letters, which each reader loads', text: 'Aé ŁőŞ', most: 513 },
  { library: 'Russian or Ukrainian, in addition', text: 'Яжїґ', most: 231, hasItalic: true },
  { library: 'Greek, in addition', text: 'Ωδή', most: 126, hasItalic: true },
]

interface Face {
  family: string
  isItalic: boolean
  ranges: [first: number, last: number][]
  file: string
}

function readFaces(styles: string): Face[] {
  return [...styles.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, rule = '']) => {
    const valueOf = (name: string) => new RegExp(`(?:^|;)\\s*${name}:([^;]*)`).exec(rule)?.[1]?.trim() ?? ''
    const ranges = valueOf('unicode-range').split(',').map((range): [number, number] => {
      const [first = '', last = first] = range.trim().replace(/^U\+/i, '').split('-')
      return [parseInt(first.replaceAll('?', '0'), 16), parseInt(last.replaceAll('?', 'F'), 16)]
    })
    return { family: valueOf('font-family').replace(/["']/g, ''), isItalic: valueOf('font-style') === 'italic', ranges, file: /url\(["']?[^)"']*?([^/)"']+\.woff2)/.exec(valueOf('src'))?.[1] ?? '' }
  })
}

void test('the fonts of a library keep their limits, and each family has letters for each script', async () => {
  const result = await build({ root: import.meta.dirname, logLevel: 'silent', build: { write: false } })
  const files = [result].flat().flatMap((each) => ('output' in each ? each.output : [])).filter((file) => file.type === 'asset')
  const sizes = new Map(files.map(({ fileName, source }) => [fileName.split('/').at(-1) ?? '', source.length]))
  const faces = readFaces(files.filter(({ fileName }) => fileName.endsWith('.css')).map(({ source }) => String(source)).join('\n'))
  for (const { library, text, most, hasItalic = false } of LIMITS) {
    // For a letter in more than one range of a font, the browser takes the last file.
    const needed = Array.from(text.replaceAll(' ', '')).flatMap((letter) => {
      const code = letter.codePointAt(0) ?? 0
      const having = faces.filter(({ isItalic, ranges }) => (hasItalic || !isItalic) && ranges.some(([first, last]) => code >= first && code <= last))
      return [...new Map(having.map((face) => [`${face.family} ${String(face.isItalic)}`, face])).values()]
    })
    assert.deepEqual([...new Set(needed.map(({ family }) => family))].sort(), Object.keys(fontFamilies).sort(), `A font has no file for "${text}". The reader sees a font of the system there.`)
    let bytes = 0
    for (const file of new Set(needed.map((face) => face.file))) {
      const size = sizes.get(file)
      assert.ok(size, `The build has no file "${file}".`)
      bytes += size
    }
    assert.ok(bytes <= most * 1000, `${library}: the fonts have ${(bytes / 1000).toFixed(1)} kB, and the limit is ${String(most)}. Use a smaller file, or raise the limit on purpose.`)
  }
})
