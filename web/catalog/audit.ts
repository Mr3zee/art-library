import { readFileSync } from 'node:fs'

export const AUDIT_FILE = new URL('../../docs/visual-audit.md', import.meta.url)

/** The states of an element, in the order of the page: the ones with work come first. */
export const AUDIT_STATES = ['Sent back by the stakeholder', 'Findings open', 'Fixed, to check again', 'Not checked', 'Passed'] as const
export type AuditState = (typeof AUDIT_STATES)[number]

export interface AuditRow {
  id: string
  name: string
  state: AuditState
  /** Each finding on its own. The file has a semicolon between them. */
  findings: readonly string[]
  /** The last finding that was fixed. */
  changed: string | null
  /** The commit of the last change. */
  commit: string | null
}

/** A fault that many elements have. One change of a shared material can repair all of them. */
export interface SharedFault {
  name: string
  look: string
  /** The IDs of the elements. */
  elements: readonly string[]
}

/** The heading of the table with the shared faults. */
const SHARED = '## The same in many elements'

const isState = (text: string): text is AuditState => AUDIT_STATES.some((state) => state === text)

const cellsOf = (line: string) => line.split('|').slice(1, -1).map((cell) => cell.trim())

/** Reads the table of the faults that many elements have. */
export function readShared(text = readFileSync(AUDIT_FILE, 'utf8')): SharedFault[] {
  const section = text.split(`${SHARED}\n`)[1]?.split('\n## ')[0]
  if (section === undefined) throw new Error(`The audit has no section "${SHARED}".`)
  // The first two lines of a table are its head.
  return section.split('\n').filter((line) => line.startsWith('|')).slice(2).map((line) => {
    const cells = cellsOf(line)
    const [name = '', look = '', list = ''] = cells
    const elements = [...list.matchAll(/`([^`]+)`/g)].map(([, id = '']) => id)
    if (cells.length !== 3 || name === '' || elements.length === 0) throw new Error(`The audit has a shared fault that nobody can read: ${line}`)
    return { name, look, elements }
  })
}

/** The heading of the table with the elements that the catalog doesn't show anymore. */
const LEFT = '## The elements that left the catalog'

/** Reads the IDs of the elements that left the catalog. */
export function readLeft(text = readFileSync(AUDIT_FILE, 'utf8')): string[] {
  const section = text.split(`${LEFT}\n`)[1]?.split('\n## ')[0]
  if (section === undefined) throw new Error(`The audit has no section "${LEFT}".`)
  return section.split('\n').filter((line) => line.startsWith('|')).slice(2).map((line) => {
    const cells = cellsOf(line)
    const id = /^`([^`]+)`$/.exec(cells[1] ?? '')?.[1]
    if (cells.length !== 4 || cells.includes('') || id === undefined) throw new Error(`The audit has an element that left, and nobody can read its row: ${line}`)
    return id
  })
}

/** Reads the table of the elements. A row that nobody can read is an error, so no element silently loses its findings. */
export function readAudit(text = readFileSync(AUDIT_FILE, 'utf8')): ReadonlyMap<string, AuditRow> {
  const rows = new Map<string, AuditRow>()
  for (const line of text.split('\n')) {
    if (!line.startsWith('| `')) continue
    const cells = cellsOf(line)
    const [id = '', name = '', state = '', findings = '', changed = '', commit = ''] = cells
    if (cells.length !== 6) throw new Error(`The audit has a row with ${String(cells.length)} cells: ${line}`)
    if (!isState(state)) throw new Error(`The audit has an unknown state "${state}" at ${id}. The states are: ${AUDIT_STATES.join(', ')}.`)
    const key = id.replaceAll('`', '')
    if (rows.has(key)) throw new Error(`The audit has two rows for ${key}.`)
    rows.set(key, { id: key, name, state, findings: findings.split(';').map((each) => each.trim()).filter((each) => each !== ''), changed: changed || null, commit: commit.replaceAll('`', '') || null })
  }
  return rows
}
