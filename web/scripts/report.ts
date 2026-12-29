/** The parts of the JSON report of Playwright that the scripts read. */
export interface Spec {
  title: string
  file: string
  line: number
  tags: string[]
  tests: { projectName: string; annotations?: { type: string; description?: string }[]; results: Result[] }[]
}
interface Result {
  status: string
  duration: number
  errors?: { message?: string; location?: { file: string; line: number } }[]
}
export interface Suite {
  title?: string
  specs?: Spec[]
  suites?: Suite[]
}

const MAX_LINES = 6
const SLOWEST = 5
const STYLES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')
const seconds = (milliseconds: number) => `${(milliseconds / 1000).toFixed(1)} s`

/** The lines of a message that say what was expected, without the log of the calls. */
function shorten(message: string): string[] {
  const lines = message.replace(STYLES, '').split('\n').map((line) => line.trimEnd()).filter((line) => line.trim())
  const end = lines.findIndex((line) => line.trim() === 'Call log:')
  return (end < 0 ? lines : lines.slice(0, end)).slice(0, MAX_LINES)
}

/**
 * The end of a run: each failed test with its place, its time, and its first lines of each error, and then the slowest tests if
 * `withSlowest` is set. Without a line, it is empty.
 */
export function report(specs: readonly Spec[], withSlowest = true): string {
  const runs = specs.flatMap((spec) => spec.tests.flatMap(({ projectName, results }) => results.map((result) => ({ ...spec, projectName, result }))))
  const failed = runs.filter(({ result }) => !['passed', 'skipped'].includes(result.status))
  const lines = failed.flatMap(({ file, line, title, projectName, result }) => [
    `FAILED  ${file}:${String(line)}  ${title}  [${projectName}, ${result.status} after ${seconds(result.duration)}]`,
    ...(result.errors ?? []).flatMap(({ message, location }) => [
      ...(location ? [`    line ${String(location.line)} of ${location.file.split('/').at(-1) ?? ''}`] : []),
      ...shorten(message ?? '').map((each) => `      ${each}`),
    ]),
  ])
  const slowest = [...runs].sort((a, b) => b.result.duration - a.result.duration).slice(0, SLOWEST)
  if (withSlowest && slowest.length > 1) lines.push('The slowest tests:', ...slowest.map(({ file, title, projectName, result }) => `  ${seconds(result.duration).padStart(8)}  ${file}  ${title}  [${projectName}]`))
  return lines.join('\n')
}
