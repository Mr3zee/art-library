const MAX_FRAME_MS = 1500

/**
 * The time of one frame in milliseconds, on a computer without a graphics card. `scripts/scale.ts` measures it at the start of a
 * run. With a graphics card, it is 0.
 */
const frameMs = Math.min(MAX_FRAME_MS, Number(process.env['SCALE_FRAME_MS'] ?? 0))

/**
 * A time limit of a test. A motion has a number of frames, so its limit has one too. It is still a limit: a book that never
 * opens is a failure.
 *
 * @param milliseconds the limit with a graphics card
 * @param frames the frames that the wait can need without one
 */
export const within = (milliseconds: number, frames: number) => Math.round(milliseconds + frames * frameMs)

/** The frames of a list of new books that fly one after the other. */
export const LIST_FRAMES = 450
