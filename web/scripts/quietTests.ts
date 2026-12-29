import { dot, type TestEvent } from 'node:test/reporters'

/**
 * The reporter of `pnpm test`: Node's `dot` reporter, which prints the failures in full. After it comes one line for each skipped test and each
 * test that is still to do, and one line with the counts and the time.
 */
export default async function* quietTests(source: AsyncIterable<TestEvent>) {
  const notes: string[] = []
  const counts = new Map<string, string>()
  async function* watch() {
    for await (const event of source) {
      const { type, data } = event
      if (type === 'test:pass' || type === 'test:fail') {
        if (data.skip !== undefined) notes.push(`SKIPPED ${data.name}`)
        else if (data.todo !== undefined) notes.push(`TODO ${data.name}`)
      }
      // The totals of the whole run have no file.
      if (type === 'test:diagnostic' && data.file === undefined) {
        const [name = '', value = ''] = data.message.split(' ')
        counts.set(name, value)
      }
      yield event
    }
  }
  yield* dot(watch())
  const count = (name: string) => counts.get(name) ?? '0'
  const seconds = (Number(count('duration_ms')) / 1000).toFixed(1)
  yield [...notes, `${count('pass')} passed, ${count('fail')} failed, ${count('skipped')} skipped, of ${count('tests')} tests in ${seconds} s`, ''].join('\n')
}
