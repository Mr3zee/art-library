/** The part of the bundler that finds the imports of a module. */
interface Modules {
  getModuleInfo: (id: string) => { importedIds: readonly string[]; dynamicallyImportedIds: readonly string[] } | null
}

const WORLD = /\/src\/world\/World\.tsx$/
const ROOM = /\/src\/world\/rooms\/\w+\/(\w+)Room\.ts$/
/** The late papers of each form of the friends. */
const FRIENDS = [/\/friends\/BookPages\.tsx$/, /\/films\/set\/SetPapers\.tsx$/]
/**
 * Several late scripts need these small modules, and the engine the first one too. Without a place of their own, each is a script more that the page has to ask for.
 */
const EVERYWHERE = /\/src\/world\/(?:useArrivedFonts|PictureParts)\.ts$/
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
 *
 * The script `friendPapers` has the papers that the late scripts of both forms of the friends need: the address book, and the television set.
 * The film room itself needs a few of these modules, for the order of the names. They are in `friendParts`, so no room loads the papers with its first view.
 * What these papers share with the engine is in `parts` too.
 */
export function sharedParts() {
  let parts: Set<string> | null = null
  let things = new Set<string>()
  const ofRoom = new Map<string, string>()
  let friendPapers = new Set<string>()
  const friendParts = new Set<string>()
  const starts = new Set<string>()
  return {
    plugin: {
      name: 'shared-parts',
      buildStart: () => {
        parts = null
        ofRoom.clear()
        friendParts.clear()
        starts.clear()
      },
      moduleParsed: ({ id }: { id: string }) => {
        if (WORLD.test(id) || ROOM.test(id)) starts.add(id)
      },
    },
    nameOf: (id: string, modules: Modules): string | null => {
      if (!parts) {
        const rooms = closureOf([...starts].filter((each) => ROOM.test(each)), modules, false)
        // A room can have late scripts of its own, for example the papers of the television set.
        const lateOfRooms = [...rooms].flatMap((module) => modules.getModuleInfo(module)?.dynamicallyImportedIds ?? []).filter((module) => !ROOM.test(module))
        const engine = closureOf([...[...starts].filter((each) => WORLD.test(each)), ...lateOfRooms], modules, true)
        parts = new Set([...rooms].filter((each) => engine.has(each) && CODE.test(each)))
        const each = [...starts].filter((start) => ROOM.test(start)).map((start) => ({ name: ROOM.exec(start)?.[1] ?? '', modules: closureOf([start], modules, false) }))
        things = new Set([...rooms].filter((module) => CODE.test(module) && !engine.has(module) && each.filter((room) => room.modules.has(module)).length > 1))
        const first = closureOf([...starts].filter((start) => WORLD.test(start)), modules, false)
        const [book = new Set<string>(), set = new Set<string>()] = FRIENDS.map((papers) => closureOf([...engine].filter((id) => papers.test(id)), modules, false))
        const both = [...book].filter((module) => CODE.test(module) && set.has(module))
        friendPapers = new Set(both.filter((module) => !first.has(module) && !rooms.has(module)))
        for (const module of parts) {
          const owners = each.filter((room) => room.modules.has(module)).map(({ name }) => name)
          if (owners.length > 1 || owners.includes(FIRST_ROOM) || first.has(module)) continue
          parts.delete(module)
          if (book.has(module)) friendParts.add(module)
          else ofRoom.set(module, `${owners.join('')}Parts`)
        }
        for (const module of both) if (first.has(module)) parts.add(module)
      }
      return parts.has(id) || EVERYWHERE.test(id) ? 'parts' : things.has(id) ? 'things' : friendPapers.has(id) ? 'friendPapers' : friendParts.has(id) ? 'friendParts' : ofRoom.get(id) ?? null
    },
  }
}
