import type { Plugin } from 'vite'

/** The engine, which the entry loads itself, see `src/App.tsx`. */
const WORLD = /\/src\/world\/World\.tsx$/
/** The room that the reader sees first, see `src/world/rooms/rooms.ts`. The engine loads the other ones after the shutter is up. */
const FIRST_ROOM = /\/src\/world\/rooms\/books\/bookRoom\.ts$/

/**
 * Names the files of the engine and of the first room in the page, so the browser loads them at the same time as the entry. Otherwise it finds them only after it ran
 * the entry.
 */
export function preloadRoom(): Plugin {
  return {
    name: 'preload-room',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (_, { bundle = {} }) => {
        const chunks = Object.values(bundle).filter((file) => file.type === 'chunk')
        const [world, room] = [WORLD, FIRST_ROOM].map((path) => chunks.find(({ facadeModuleId }) => facadeModuleId !== null && path.test(facadeModuleId)))
        const entry = chunks.find(({ isEntry }) => isEntry)
        // `firstPicture.test.ts` builds the page without the app.
        if (!world && entry?.dynamicImports.length === 0) return []
        if (!world || !room) throw new Error('The build has no file for the engine or for the first room: compare `src/App.tsx` and `src/world/rooms/rooms.ts` with `scripts/preloadRoom.ts`.')
        const known = new Set([entry?.fileName, ...(entry?.imports ?? [])])
        return [...new Set([world.fileName, room.fileName, ...world.imports, ...room.imports])].filter((name) => !known.has(name)).map((name) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${name}` }, injectTo: 'head' }))
      },
    },
  }
}
