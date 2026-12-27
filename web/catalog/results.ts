import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Recorded, Still } from './shots.ts'

export const OUT = fileURLToPath(new URL('out/', import.meta.url))

/** The file `result.json` of one element. */
export interface Result {
  id: string
  commit: string
  date: string
  seconds: number
  stills: Still[]
  motions: Recorded[]
  notes: string[]
  errors: string[]
}

const git = (...args: string[]) => execFileSync('git', args, { cwd: fileURLToPath(new URL('.', import.meta.url)), encoding: 'utf8' }).trim()

/** The commit of the pictures. A change that isn't in a commit has a mark. */
export const currentCommit = () => `${git('rev-parse', '--short=8', 'HEAD')}${git('status', '--porcelain', '--', '..') ? '+' : ''}`

export const readResult = (out: string, id: string): Result | null => {
  const file = `${out}/${id}/result.json`
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Result) : null
}

/** The words "commit, time" of the shoot. */
export const shotOf = ({ commit, date }: Pick<Result, 'commit' | 'date'>) => `${commit}, ${dateOf(date)}`

/** A time as the page writes it. */
export const dateOf = (date: string) => `${date.slice(0, 10)} ${date.slice(11, 16)} UTC`
