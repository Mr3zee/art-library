import type { LightTableView, LightTableViewModel } from 'art-library-client'
import { useEffect, useRef, useState } from 'react'
import { playSound } from '../../sound/player.ts'
import { say, t } from '../../texts/texts.ts'
import { readOwnPicture } from '../papers/ownPicture.ts'

/** The file of the reader on its way to the table. */
export function useOwnPicture(table: LightTableView | null | undefined, model: LightTableViewModel) {
  /** The file, for the time when the server doesn't have it. */
  const [ownUrl, setOwnUrl] = useState<string | null>(null)
  const [isReading, setIsReading] = useState(false)
  const isThere = useRef(true)
  useEffect(() => () => { if (ownUrl) URL.revokeObjectURL(ownUrl) }, [ownUrl])
  useEffect(() => {
    isThere.current = true
    return () => { isThere.current = false }
  }, [])
  const add = async (file: File | undefined) => {
    if (!file || !table?.canReplace || table.isSaving || isReading) return
    setIsReading(true)
    try {
      const own = await readOwnPicture(file)
      if (!isThere.current) return
      setOwnUrl(own.size ? URL.createObjectURL(new Blob([own.content], { type: own.type })) : null)
      playSound('paper')
      model.addPicture(own.content, own.type, own.size?.width ?? null, own.size?.height ?? null)
    } catch {
      // The file is gone, or the browser can't read it. An empty picture shows the reason on the table.
      if (isThere.current) model.addPicture(new ArrayBuffer(0), file.type, null, null)
    } finally {
      setIsReading(false)
    }
  }
  return { ownUrl, isReading, add }
}

/** What the reader must know now, or an empty text. */
export const newsOf = ({ problem, pictureProblem, isSaving, isUploading }: LightTableView, isReading: boolean): string =>
  say(problem?.message) || say(pictureProblem) || (isSaving ? t('film.table.saving') : isUploading || isReading ? t('film.table.uploading') : '')
