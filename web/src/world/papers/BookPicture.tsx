import { hatchPath } from '../books/plateShape.ts'

const RAYS = Array.from({ length: 13 }, (_, index) => {
  const angle = (Math.PI * (index + 0.5)) / 13
  const [x, y] = [Math.cos(angle), Math.sin(angle)]
  const [near, far] = [index % 2 === 0 ? 9.4 : 10.4, index % 2 === 0 ? 15.4 : 13.4]
  return `M${(20 + x * near).toFixed(2)} ${(15.5 - y * near).toFixed(2)} L${(20 + x * far * 1.2).toFixed(2)} ${(15.5 - y * far).toFixed(2)}`
}).join(' ')
/** The dark behind the shut book. */
const DARK = hatchPath((y) => (y > 4 && y < 23.5 ? 9.2 : 0))

/** An open book in the light for friends, or a shut one with a clasp in the dark. The painter of the page knows circles and paths, see `inkPainter.ts`. */
export function BookPicture({ isHidden }: { isHidden: boolean }) {
  return (
    <svg className="plate-picture" viewBox="0 0 40 26">
      {isHidden ? (
        <>
          <path className="plate-fine" d={DARK} />
          <path d="M14 5 H27.5 V19.5 H14 C11.6 19.5 11.6 22.6 14 22.6 H27.5 V19.5" />
          <path d="M14 5 C12.6 5 12.2 6 12.2 7 V21" />
          <path className="plate-fine" d="M16.4 5 V19.5 M14 21 H27.5" />
          <path d="M29 10 H23.4 V14.4 H29 Z" />
          <circle cx="25.4" cy="12.2" r="0.6" />
        </>
      ) : (
        <>
          <path className="plate-fine" d={RAYS} />
          <path d="M20 12.4 C17.4 9.8 13.4 9.4 9.6 10.4 V22.4 C13.4 21.4 17.4 21.8 20 24.4 C22.6 21.8 26.6 21.4 30.4 22.4 V10.4 C26.6 9.4 22.6 9.8 20 12.4 V24.4" />
          <path className="plate-fine" d="M12 13.2 C14.2 12.8 16.2 13.1 17.8 14.1 M12 16 C14.2 15.6 16.2 15.9 17.8 16.9 M12 18.8 C14.2 18.4 16.2 18.7 17.8 19.7" />
          <path className="plate-fine" d="M28 13.2 C25.8 12.8 23.8 13.1 22.2 14.1 M28 16 C25.8 15.6 23.8 15.9 22.2 16.9 M28 18.8 C25.8 18.4 23.8 18.7 22.2 19.7" />
        </>
      )}
    </svg>
  )
}
