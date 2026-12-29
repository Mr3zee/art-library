/** Open Library sends an image of one pixel for a missing cover. */
const MIN_IMAGE_PX = 20

/** Calls `onEnd` with the image, or with `null` when there is no cover. */
export function loadImage(url: string, onEnd: (image: HTMLImageElement | null) => void) {
  const image = new Image()
  // Without the permission of the server, the image can't be a texture. The book then keeps its cloth cover.
  image.crossOrigin = 'anonymous'
  image.onload = () => {
    onEnd(image.naturalWidth > MIN_IMAGE_PX ? image : null)
  }
  image.onerror = () => {
    onEnd(null)
  }
  image.src = url
}
