/** The shutters: oak slats, or a curtain of velvet. */
export type ShutterLook = 'slats' | 'curtain'

/**
 * The shutter of each room by the ID of the room. The page must know it before the script of the room is there, so it is a list of its own.
 * A test compares it with the descriptions of the rooms.
 */
export const SHUTTERS: Readonly<Record<string, ShutterLook>> = { books: 'slats', films: 'curtain' }

/** @param room the ID on the page, or `undefined` for the first room */
export const shutterOf = (room: string | undefined): ShutterLook => SHUTTERS[room ?? 'books'] ?? 'slats'

/** @param asked the value that `?room=<id>` gave to the page, see `firstPicture.ts`. A real server ignores it, so no address opens a closed room there. */
export const roomFor = (isDemo: boolean, asked: string | undefined): string | undefined => (isDemo ? asked : undefined)
