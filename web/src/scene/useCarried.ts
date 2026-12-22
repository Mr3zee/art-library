import type { BookView } from 'art-library-client'
import { useState } from 'react'
import type { Landing } from '../bookcase/BookRow.tsx'
import { findMoved } from './books.ts'
import { findSpot, placeSections, type Scene, type Spot } from './rows.ts'

/** A book between two places: in the hand, or on its way to a place. */
export interface Carried {
  number: number
  book: BookView
  from: Spot
}

/** After a large change from another device, the other books are at their new place at once. */
const MAX_FLIGHTS = 8

/** The books that are not on a board now, and the last book that came back to one. */
export function useCarried(scene: Scene) {
  const { view, geometry } = scene
  const [carried, setCarried] = useState<Carried[]>([])
  const [landing, setLanding] = useState<Landing | null>(null)

  // A book that changed its row without a hand flies to its place, for example after a rejected move.
  const [lastView, setLastView] = useState(view)
  if (lastView !== view) {
    setLastView(view)
    const before = { ...scene, view: lastView, sections: placeSections(lastView.shelves, geometry.bays).sections }
    const flights = findMoved(before, scene)
      .filter(({ book }) => carried.every((each) => each.book.itemId !== book.itemId))
      .slice(0, Math.max(0, MAX_FLIGHTS - carried.length))
    if (flights.length > 0) {
      const number = nextNumber(carried)
      setCarried([...carried, ...flights.map((flight, index) => ({ ...flight, number: number + index }))])
    }
  }

  const land = (itemId: string) => {
    setLanding((last) => ({ itemId, number: (last?.number ?? 0) + 1 }))
  }

  return {
    carried,
    landing,
    land,
    takeInHand: (itemId: string) => {
      const spot = findSpot(scene, itemId)
      if (!spot) return
      setCarried((all) => [
        ...all.filter((each) => each.book.itemId !== itemId),
        { number: nextNumber(all), book: spot.placed.book, from: spot },
      ])
    },
    finish: ({ number, book }: Carried) => {
      setCarried((all) => all.filter((each) => each.number !== number))
      land(book.itemId)
    },
  }
}

function nextNumber(carried: Carried[]): number {
  return Math.max(0, ...carried.map((each) => each.number)) + 1
}
