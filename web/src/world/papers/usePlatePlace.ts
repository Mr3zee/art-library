import { useCallback, useState } from 'react'
import { platePlace, type PlatePlace } from '../books/plateShape.ts'
import type { pagesOf } from '../books/spread.ts'
import { useArrivedFonts } from '../useArrivedFonts.ts'

/**
 * The place of the bookplate, from the print of the title page. It is measured one time, so the plate stays there when the lower print grows, for
 * example when the reader takes a stamp. Only other letters of the print measure it again.
 *
 * @param scale CSS pixels for one millimeter of the book, or 0 without the 3D scene. The plate is a line of the plain sheet then.
 * @param isLaidOut the title page has its layout
 * @returns the place, and the `ref` of the title page
 */
export function usePlatePlace({ width, height }: ReturnType<typeof pagesOf>, scale: number, isLaidOut: boolean) {
  const [place, setPlace] = useState<{ place: PlatePlace; arrivedFonts: number } | null>(null)
  const arrivedFonts = useArrivedFonts()
  const measure = useCallback((title: HTMLElement | null) => {
    const [header, footer] = [title?.querySelector('header'), title?.querySelector('footer')]
    if (!title || !header || !footer || !isLaidOut) return
    const { top } = title.getBoundingClientRect()
    const lower = scale > 0 ? (header.getBoundingClientRect().bottom - top) / scale : 0
    const upper = scale > 0 ? (footer.getBoundingClientRect().top - top) / scale : height
    setPlace((before) => (before?.arrivedFonts === arrivedFonts ? before : { place: platePlace({ width, height }, lower, upper), arrivedFonts }))
  }, [width, height, scale, isLaidOut, arrivedFonts])
  return [place?.place ?? null, measure] as const
}
