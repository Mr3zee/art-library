// The things of the room have these marks for the collision check. They are apart from its code, so no script of a thing brings that code along.

/** The mark in `userData` of a mesh that is solid but throws no shadow. The collision check looks for it. */
export const SOLID = 'isSolid'

/** A sheet that bends has this list in the `userData` of its geometry. */
export const BENT = 'bentSheets'

/** The net of points of a sheet that bends across its columns. */
export interface BentSheet {
  start: number
  columns: number
  rows: number
}
