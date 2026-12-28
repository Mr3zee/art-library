import { smooth } from '../../books/pose.ts'

/** What the glass of the set shows. A line stands on it while the friend's library loads, and a dot stays for a moment when the tube goes off. */
export type TubeShow = 'dark' | 'line' | 'room' | 'dot' | 'snow'

export interface TubeFrame {
  picture: 'none' | 'line' | 'room' | 'snow'
  /** The light of the tube, from 0 to 1. */
  light: number
  /** The part of the glass that the picture has, from its middle. */
  width: number
  height: number
  /** Another number for each other picture of the snow. */
  grain: number
}

/** The thinnest beam that the tube shows, as a part of the glass. */
const BEAM = { height: 0.03, width: 0.03 } as const
const DARK: TubeFrame = { picture: 'none', light: 0, width: 0, height: 0, grain: 0 }
/** In seconds. */
const LINE = { opens: 0.24 } as const
const ROOM = { opens: 0.42, isWarm: 1.1, first: 0.35 } as const
const DOT = { falls: 0.16, isDot: 0.36, isGone: 0.85 } as const
const SNOW = { opens: 0.16, light: 0.62, picturesPerSecond: 12, still: 10 } as const

/** After this time, the picture of a show doesn't change anymore, so the room draws no frame for it. */
export const TUBE_SECONDS: Readonly<Record<TubeShow, number>> = { dark: 0, line: LINE.opens, room: ROOM.isWarm, dot: DOT.isGone, snow: SNOW.still }

/**
 * @param seconds since the show began
 * @param before what the glass showed when the tube went off: a dot falls from the picture that was there
 */
export function planTube(show: TubeShow, seconds: number, before: 'line' | 'room' | 'snow' = 'room'): TubeFrame {
  const time = Math.min(seconds, TUBE_SECONDS[show])
  switch (show) {
    case 'dark':
      return DARK
    case 'line':
      return { picture: 'line', light: smooth(0, LINE.opens * 0.5, time), width: BEAM.width + (1 - BEAM.width) * smooth(0, LINE.opens, time), height: BEAM.height, grain: 0 }
    case 'room':
      return { picture: 'room', light: ROOM.first + (1 - ROOM.first) * smooth(ROOM.opens * 0.5, ROOM.isWarm, time), width: 1, height: BEAM.height + (1 - BEAM.height) * smooth(0, ROOM.opens, time), grain: 0 }
    case 'snow':
      return { picture: 'snow', light: SNOW.light * smooth(0, SNOW.opens, time), width: 1, height: BEAM.height + (1 - BEAM.height) * smooth(0, SNOW.opens, time), grain: Math.floor(time * SNOW.picturesPerSecond) }
    case 'dot': {
      if (time >= DOT.isGone) return DARK
      const from = before === 'line' ? BEAM.height : 1
      return {
        // A picture that is thin enough is a beam, and a beam has no picture.
        picture: time < DOT.falls && before !== 'line' ? before : 'line',
        light: (before === 'snow' ? SNOW.light + (1 - SNOW.light) * smooth(0, DOT.falls, time) : 1) * (1 - smooth(DOT.isDot, DOT.isGone, time)),
        width: 1 - (1 - BEAM.width) * smooth(DOT.falls, DOT.isDot, time),
        height: from + (BEAM.height - from) * smooth(0, DOT.falls, time),
        grain: 0,
      }
    }
  }
}
