import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEnv, type Plugin } from 'vite'
import { isOfKeeper, readCatalog, readTexts, toModule, toTestModule, type Message } from './catalog.ts'

const SOURCE = fileURLToPath(new URL('../../shared/messages', import.meta.url))
const TARGET = fileURLToPath(new URL('../src/texts', import.meta.url))
const FILES = ['en-US.json', 'notes.json', 'messages.schema.json'] as const

/** Reads and checks the catalog of the repository. */
export function loadCatalog(): Message[] {
  const [texts, notes, schema] = FILES.map((file) => readFileSync(join(SOURCE, file), 'utf8')) as [string, string, string]
  const [names = ''] = Object.keys((JSON.parse(schema) as { patternProperties: Record<string, unknown> }).patternProperties)
  return readCatalog(readTexts(texts, FILES[0], new RegExp(names)), readTexts(notes, FILES[1], new RegExp(names)), 'en-US')
}

/** Writes the TypeScript files of the catalog. An equal file stays as it is, so nothing builds again. */
export function writeMessages() {
  const messages = loadCatalog()
  const files = [
    ['english.gen.ts', toModule(messages.filter((each) => !isOfKeeper(each)))],
    ['keeperEnglish.gen.ts', toModule(messages.filter(isOfKeeper), 'keeperEnglish', 'KeeperMessages')],
    ['testLanguage.gen.ts', toTestModule(messages)],
  ] as const
  for (const [file, text] of files) {
    const path = join(TARGET, file)
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text) writeFileSync(path, text)
  }
}

/** Makes the files of the catalog before a build, and again after each change of the catalog while the dev server runs. */
export function messages(): Plugin {
  let isDemo = false
  return {
    name: 'art-library:messages',
    config: (config, { mode, command }) => {
      writeMessages()
      // A constant, so a build for a real library has no code that loads the test language.
      const gateway = loadEnv(mode, config.root ?? process.cwd(), 'VITE_')['VITE_GATEWAY'] ?? (command === 'serve' ? 'demo' : 'http')
      isDemo = gateway === 'demo'
      return { define: { HAS_TEST_LANGUAGE: String(isDemo) } }
    },
    configureServer({ watcher, config }) {
      watcher.add(FILES.map((file) => join(SOURCE, file)))
      watcher.on('change', (path) => {
        if (!FILES.some((file) => path === join(SOURCE, file))) return
        try {
          writeMessages()
        } catch (error) {
          config.logger.error(error instanceof Error ? error.message : String(error))
        }
      })
    },
    // Only the demo has the test language.
    generateBundle(_, bundle) {
      if (isDemo) return
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === 'chunk' && Object.keys(chunk.modules).some((id) => id.endsWith('testLanguage.gen.ts'))) this.error('The build for a real library has the test language.')
      }
    },
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    writeMessages()
  } catch (error) {
    console.error(`shared/messages: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
