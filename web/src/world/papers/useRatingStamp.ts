import type { EntryView, OpenBookViewModel } from 'art-library-client'
import { useLayoutEffect, useState } from 'react'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { useLatest } from '../../useLatest.ts'
import type { Engine } from '../Engine.ts'
import { RatingStamp } from './RatingStamp.ts'

/** The stamp waits for the last turn of the wheel. */
const WAIT_MS = 450

interface RatingStampOptions {
  /** `null` without the 3D scene. The print changes at once then. */
  engine: Engine | null
  model: OpenBookViewModel
  /** The line that the user writes, or `null`. */
  entry: EntryView | null
  /** The stamp falls on a printed number. */
  onPress: (whole: number) => void
}

/** Connects the stamp for the ratings with the line that is open. */
export function useRatingStamp({ engine, model, entry, onPress }: RatingStampOptions): RatingStamp {
  const latest = useLatest({
    write: (rating: number | null) => {
      model.stampRating(rating)
    },
    press: onPress,
    turn: (face: number, steps: number) => {
      engine?.stamp.turnWheel(face, steps)
    },
    refuse: (steps: number) => {
      engine?.stamp.refuseTurn(steps)
    },
  })
  const [stamp] = useState(
    () =>
      new RatingStamp({
        ...latest,
        erase: () => {
          playSound('paper')
        },
        isStill: prefersReducedMotion,
        fall: tokens['motion.stamp'],
      }),
  )
  const key = entry && (entry.isOpinion ? 'opinion' : (entry.readId ?? 'new'))
  const rating = entry?.rating?.quarters ?? null
  const hasScene = engine !== null
  useLayoutEffect(() => {
    stamp.waitFor(hasScene ? WAIT_MS : 0)
  }, [stamp, hasScene])
  useLayoutEffect(() => {
    if (key === null) stamp.close()
    else stamp.start(key, rating)
  }, [stamp, key, rating])
  useLayoutEffect(
    () => () => {
      stamp.close()
    },
    [stamp],
  )
  return stamp
}
