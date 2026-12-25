import { hatchPath } from '../books/plateShape.ts'

/** The light that leaves the lens. */
const LIGHT = Array.from({ length: 7 }, (_, index) => {
  const side = index - 3
  const end = index % 2 === 0 ? 38 : 34.5
  const slope = side * 0.16
  return `M22.4 ${(13 + side * 1.45).toFixed(2)} L${String(end)} ${(13 + side * 1.45 + slope * (end - 22.4)).toFixed(2)}`
}).join(' ')
/** The dark behind the shut can. */
const DARK = hatchPath((y) => (y > 4 && y < 23 ? 13.4 : 0))

/** The lens of a projector with its light, or a shut can in the dark. The painter of the page knows circles and paths, see `inkPainter.ts`. */
export function FilmPicture({ isHidden }: { isHidden: boolean }) {
  return (
    <svg className="plate-picture" viewBox="0 0 40 26">
      {isHidden ? (
        <>
          <path className="plate-fine" d={DARK} />
          <path d="M8 9.4 C8 3.6 32 3.6 32 9.4 C32 15.2 8 15.2 8 9.4 V17 C8 22.8 32 22.8 32 17 V9.4" />
          <path d="M8 12.2 C8 18 32 18 32 12.2" />
          <path className="plate-fine" d="M11.4 9.2 C11.4 5.6 28.6 5.6 28.6 9.2 C28.6 12.8 11.4 12.8 11.4 9.2 Z" />
        </>
      ) : (
        <>
          <path className="plate-fine" d={LIGHT} />
          <path d="M2.6 8.4 H12.4 V17.6 H2.6 Z M12.4 6 H17.4 V20 H12.4 Z M17.4 7.6 C21 10.4 21 15.6 17.4 18.4" />
          <path className="plate-fine" d="M5.4 8.4 V17.6 M7.4 8.4 V17.6 M9.4 8.4 V17.6 M14.9 6 V20" />
        </>
      )}
    </svg>
  )
}
