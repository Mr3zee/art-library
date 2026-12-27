import { rest } from '../drives.ts'
import type { Drive, WorldElement } from '../types.ts'

/** The room isn't in the list of the rooms yet. The test of the cabinet puts the finished parts into a room, and nothing else of that room is in a picture. */
const enterGames: Drive = async (page) => {
  await page.evaluate(async () => {
    const { engine, loadCabinet } = window.room
    const { createCabinetRoom } = (await loadCabinet?.()) ?? {}
    if (!createCabinetRoom) throw new Error('This build has no games room.')
    await engine.enterRoom(createCabinetRoom(engine.description).description)
  })
  await rest(page)
}

const GAMES = { room: 'games', url: '/', items: [], papers: [], motions: [] } as const
const DOOR = ['piece:cabinet door left'] as const

/** The first parts of the games room. */
export const GAME_ROOM: readonly WorldElement[] = [
  {
    ...GAMES, id: 'games-cabinet', name: 'Red steel cabinet', zone: 'Cabinet', files: ['world/rooms/games/cabinet.ts', 'world/rooms/games/SteelBuilder.ts', 'world/rooms/games/lacquer.ts', 'world/rooms/games/paints.ts', 'world/rooms/games/measures.ts'],
    parts: ['piece:cabinet', 'piece:cabinet door left', 'piece:cabinet door right'], ground: 'floor', turn: [32, 18], context: "The room of the games isn't built yet, and the doors don't open yet.",
    states: [{ name: 'Shut', near: [0.06, 0.12], go: enterGames }, { name: 'One door with its vents and its lock', near: [0.88, 0.5], parts: DOOR, ground: 'air', go: enterGames }],
  },
  {
    ...GAMES, id: 'games-wall', name: 'White wall with its skirting board', zone: 'Walls and floors', files: ['world/rooms/games/surfaces.ts', 'world/rooms/games/furniture.ts'], parts: ['walls'], ground: 'none', isWide: true, turn: [24, 8],
    states: [{ name: 'At rest', near: [0.5, 0.88], go: enterGames }],
  },
  {
    ...GAMES, id: 'games-floor', name: 'Floor of pale ash', zone: 'Walls and floors', files: ['world/rooms/games/furniture.ts', 'world/rooms/games/surfaces.ts'], parts: ['walls'], fit: ['piece:floor'], ground: 'none', isWide: true, turn: [20, 40],
    states: [{ name: 'At rest', near: [0.5, 0.9], go: enterGames }],
  },
]
