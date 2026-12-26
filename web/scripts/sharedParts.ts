/** The part of the bundler that finds the imports of a module. */
interface Modules {
  getModuleInfo: (id: string) => { importedIds: readonly string[]; dynamicallyImportedIds: readonly string[] } | null
}

const WORLD = /\/src\/world\/World\.tsx$/
const ROOM = /\/src\/world\/rooms\/\w+\/(\w+)Room\.ts$/
/** The first view loads this room. */
const FIRST_ROOM = 'book'
/** The texts and the design have their own scripts, because the page without the 3D scene needs them too. */
const CODE = /\/src\/(?!texts\/|design\/).*\.tsx?$/

/** The modules that load with the first ones. @param hasLate also the scripts that load later, but not the rooms */
function closureOf(starts: readonly string[], modules: Modules, hasLate: boolean): Set<string> {
  const found = new Set<string>()
  const waiting = [...starts]
  for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
    if (found.has(id)) continue
    found.add(id)
    const info = modules.getModuleInfo(id)
    waiting.push(...(info?.importedIds ?? []))
    if (hasLate) waiting.push(...(info?.dynamicallyImportedIds ?? []).filter((each) => !ROOM.test(each)))
  }
  return found
}

/**
 * Names the script `parts` for each module that a room shares with the engine or with a late script. Without it, the bundler puts most of them into the
 * script of the engine, and a room imports the engine. Firefox then holds the `load` event of the page until the engine is there too.
 *
 * The script `things` has the modules that more than one room needs, and the engine doesn't: most of the objects.
 *
 * A module that one room shares only with a late script has nothing to do in the first view of the other rooms. So it goes into a script of
 * this room, for example `filmParts` with the places on the punch strip of a series. The first view of the books needs all of its modules, so the
 * books have no such script.
 */
export function sharedParts() {
  let parts: Set<string> | null = null
  let things = new Set<string>()
  const ofRoom = new Map<string, string>()
  const starts = new Set<string>()
  return {
    plugin: {
      name: 'shared-parts',
      buildStart: () => {
        parts = null
        ofRoom.clear()
        starts.clear()
      },
      moduleParsed: ({ id }: { id: string }) => {
        if (WORLD.test(id) || ROOM.test(id)) starts.add(id)
      },
    },
    nameOf: (id: string, modules: Modules): string | null => {
      if (!parts) {
        const engine = closureOf([...starts].filter((each) => WORLD.test(each)), modules, true)
        const rooms = closureOf([...starts].filter((each) => ROOM.test(each)), modules, false)
        parts = new Set([...rooms].filter((each) => engine.has(each) && CODE.test(each)))
        const each = [...starts].filter((start) => ROOM.test(start)).map((start) => ({ name: ROOM.exec(start)?.[1] ?? '', modules: closureOf([start], modules, false) }))
        things = new Set([...rooms].filter((module) => CODE.test(module) && !engine.has(module) && each.filter((room) => room.modules.has(module)).length > 1))
        const first = closureOf([...starts].filter((start) => WORLD.test(start)), modules, false)
        for (const module of parts) {
          const owners = each.filter((room) => room.modules.has(module)).map(({ name }) => name)
          if (owners.length > 1 || owners.includes(FIRST_ROOM) || first.has(module)) continue
          parts.delete(module)
          ofRoom.set(module, `${owners.join('')}Parts`)
        }
      }
      return parts.has(id) ? 'parts' : things.has(id) ? 'things' : ofRoom.get(id) ?? null
    },
  }
}
