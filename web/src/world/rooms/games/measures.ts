/** The sizes of the red cabinet in millimeters, see "One scale" in `docs/media-rooms.md`. They are the outer sizes, with the lid and the legs. */
export const CABINET = { width: 1190, height: 630, depth: 360, free: 181, body: 199 } as const

/** The distances from the wall to the reader. The boxes of the shelves go up and down between the wall and the cabinet. */
export const FROM_WALL = { cabinetBack: 190, cabinetFront: 550 } as const

/** The outer radius of each fold of the red sheet steel. */
export const FOLD_MM = 1.5
/** The dark gap around a door, and how far the door is behind the frame. */
export const GAP_MM = 3
export const DOOR_BACK_MM = 1
/** The thickness of the sheet. */
export const SHEET_MM = 1.2

/** The lid stands out over the body at each side, and a dark line is below it. */
export const LID = { height: 25.5, out: 3, line: 1.5 } as const
export const LEG_MM = 22

/** A group of vents on a door. The places are parts of the width of the door. `first` is the height of the lowest vent above the lower edge of the door. */
export const VENTS = { count: 5, step: 25.2, width: 105, groups: [0.2, 0.602], first: 221 } as const
/** One vent: the hood that the press pushed out of the sheet, and the open slot below its edge. */
export const VENT = { hood: 14, out: 6.6, slot: 4.6 } as const

/** The cylinder lock. `side` is its distance from the edge of the door at the middle of the cabinet. */
export const LOCK = { radius: 16.5, side: 24.5, up: 204 } as const
