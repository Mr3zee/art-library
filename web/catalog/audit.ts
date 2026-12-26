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

const isState = (text: string): text is AuditState => AUDIT_STATES.some((state) => state === text)

/** Reads the table. A row that nobody can read is an error, so no element silently loses its findings. */
export function readAudit(text = readFileSync(AUDIT_FILE, 'utf8')): ReadonlyMap<string, AuditRow> {
  const rows = new Map<string, AuditRow>()
  for (const line of text.split('\n')) {
    if (!line.startsWith('| `')) continue
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim())
    const [id = '', name = '', state = '', findings = '', changed = '', commit = ''] = cells
    if (cells.length !== 6) throw new Error(`The audit has a row with ${String(cells.length)} cells: ${line}`)
    if (!isState(state)) throw new Error(`The audit has an unknown state "${state}" at ${id}. The states are: ${AUDIT_STATES.join(', ')}.`)
    const key = id.replaceAll('`', '')
    if (rows.has(key)) throw new Error(`The audit has two rows for ${key}.`)
    rows.set(key, { id: key, name, state, findings: findings.split(';').map((each) => each.trim()).filter((each) => each !== ''), changed: changed || null, commit: commit.replaceAll('`', '') || null })
  }
  return rows
}
