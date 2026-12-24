import type { Plugin } from 'vite'

/** The part of the app that the entry loads itself, see `src/App.tsx`. */
const ROOM = /\/src\/world\/World\.tsx$/

/**
 * Names the files of the room in the page, so the browser loads them at the same time as the entry. Otherwise it finds them only after it ran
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
        const room = chunks.find(({ facadeModuleId }) => facadeModuleId !== null && ROOM.test(facadeModuleId))
        const entry = chunks.find(({ isEntry }) => isEntry)
        // `firstPicture.test.ts` builds the page without the app.
        if (!room && entry?.dynamicImports.length === 0) return []
        if (!room) throw new Error('The build has no file for the room: compare `src/App.tsx` with `scripts/preloadRoom.ts`.')
        const known = new Set([entry?.fileName, ...(entry?.imports ?? [])])
        return [room.fileName, ...room.imports].filter((name) => !known.has(name)).map((name) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${name}` }, injectTo: 'head' }))
      },
    },
  }
}
