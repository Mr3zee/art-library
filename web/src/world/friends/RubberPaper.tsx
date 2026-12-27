import { useMemo, type ReactNode } from 'react'
import { useLatest } from '../../useLatest.ts'
import type { Engine } from '../Engine.ts'
import { RubberPaperContext, type RubberPaper as Paper } from './inkRubber.ts'

interface RubberPaperProps extends Omit<Paper, 'engine'> {
  engine: Engine | null
  children: ReactNode
}

/** A paper with ink that the rubber can take away, see `useInk`. */
export function RubberPaper({ engine, unit, z, waits, onPlace, children }: RubberPaperProps) {
  const latest = useLatest({ onPlace })
  const paper = useMemo(() => engine && { engine, unit, z, waits, onPlace: latest.onPlace }, [engine, unit, z, waits, latest])
  return <RubberPaperContext value={paper}>{children}</RubberPaperContext>
}
