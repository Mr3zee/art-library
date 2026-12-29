/** The part of the desk that fills the window when the reader comes near to it, in millimeters. */
export interface NearPlace {
  /** The middle of what the reader looks at, on the desk top. */
  lookAt: { readonly x: number; readonly y: number; readonly z: number }
  width: number
  height: number
  /** How far its things stand out to the reader. A paper in the hand is in front of them. */
  out: number
}

const MARGIN_PX = 28

/** CSS pixels for one millimeter of the place, when it fills the window. */
export const unitOfPlace = ({ width, height }: Pick<NearPlace, 'width' | 'height'>, screen: { width: number; height: number }): number =>
  Math.min((screen.width - 2 * MARGIN_PX) / width, (screen.height - 2 * MARGIN_PX) / height)
