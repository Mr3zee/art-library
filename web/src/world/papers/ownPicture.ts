/** The server makes a larger picture smaller itself, so more pixels have no use. */
const LONGEST_SIDE = 2_000
/** `BookLimits.COVER_MAX_BYTES`. */
const MAX_BYTES = 2 * 1024 * 1024
/** The first one that gives a small enough file. */
const QUALITIES = [0.92, 0.8, 0.65, 0.5]
/** The types that the server takes. The card explains all other ones. */
export const PICTURE_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp']

export interface OwnPicture {
  content: ArrayBuffer
  type: string
  /** In pixels, or `null` when the browser couldn't draw the picture. */
  size: { width: number; height: number } | null
}

/** The size with the same proportions and with at most `longest` pixels on its longer side. A small picture stays as it is. */
export function fitInto(width: number, height: number, longest: number): { width: number; height: number } {
  const scale = Math.min(1, longest / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/**
 * Reads a file of the reader for the upload. The browser draws the picture again:
 * - A large photo from a phone fits into the limit of the server.
 * - The new file has no metadata, so the place and the time of a photo stay on the device.
 *
 * When the browser can't draw the picture, the result is the file as it is, with its metadata. The server removes them, and the checks of the card
 * and of the server explain what is wrong with the file.
 */
export async function readOwnPicture(file: File): Promise<OwnPicture> {
  const drawn = PICTURE_TYPES.includes(file.type) ? await drawAgain(file).catch(() => null) : null
  return drawn
    ? { content: await drawn.blob.arrayBuffer(), type: drawn.blob.type, size: drawn.size }
    : { content: await file.arrayBuffer(), type: file.type, size: null }
}

/** Returns `null` when no quality gives a small enough JPEG, or when the browser changes what a page reads from a canvas. */
async function drawAgain(file: File): Promise<{ blob: Blob; size: { width: number; height: number } } | null> {
  // The camera of a phone writes the direction of the photo into its metadata.
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, fitInto(image.width, image.height, LONGEST_SIDE))
    const context = canvas.getContext('2d')
    if (!context || !canReadCanvas()) return null
    // A JPEG has no transparent areas. The server also makes them white.
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    for (const quality of QUALITIES) {
      const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, 'image/jpeg', quality) })
      if (blob?.type === 'image/jpeg' && blob.size <= MAX_BYTES) return { blob, size: { width: canvas.width, height: canvas.height } }
    }
    return null
  } finally {
    image.close()
  }
}

/** With its protection against fingerprints, Firefox gives a page noise in place of the canvas. The upload would be this noise. */
function canReadCanvas(): boolean {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: 8, height: 8 })
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return false
  const written = context.createImageData(8, 8)
  // Red, green, blue, and no transparency for each pixel.
  written.data.set(Array.from({ length: 64 }, () => [64, 128, 192, 255]).flat())
  context.putImageData(written, 0, 0)
  const read = context.getImageData(0, 0, 8, 8).data
  // Other browsers change a color only by a few steps, which nobody sees.
  return read.every((value, index) => Math.abs(value - (written.data[index] ?? 0)) <= 8)
}
