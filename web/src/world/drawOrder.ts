/**
 * The order of the solid things in a frame: the nearest ones first. The light of a pixel is most of the time of a frame, and
 * a graphics card doesn't compute it for a thing behind another one that is already there. All other things have 0.
 */
export const DRAW_ORDER = { door: -3, openBook: -2, books: -1, bookcase: 1, wall: 2 } as const
