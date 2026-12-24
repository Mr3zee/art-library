export interface ProgramRecord {
  name: string
  /** When the program was linked, in milliseconds since the start of the page. */
  at: number
  compile: number
  link: number
  /** The first question about the program waits until the browser has compiled it. */
  wait: number
  /** The characters of both shaders. */
  size: number
}

export interface LoadRecording {
  /** The sums of the progress on the shutter, with their times. */
  stages: { share: number; at: number }[]
  /** The start of the lift and its end. */
  lift: number | null
  gone: number | null
  /** The longest time in which the page did nothing else, until the lift. */
  block: number
  blocks: { at: number; time: number }[]
  /** The time in all calls of WebGL until the lift. */
  gl: number
  programs: ProgramRecord[]
  calls: { name: string; count: number; time: number }[]
  /** The marks of the app, see `Engine.prepare`. */
  marks: { name: string; at: number }[]
}

/**
 * Records what the browser does until the shutter goes up. Add it before the page opens.
 *
 * @param salt a number that goes into each shader, or 0. With a new number, no cache knows the shaders.
 */
export function installLoadRecorder(salt: number) {
  const stages: LoadRecording['stages'] = []
  const blocks: LoadRecording['blocks'] = []
  const programs = new Map<WebGLProgram, ProgramRecord>()
  const sources = new Map<WebGLShader, { name: string; size: number; compile: number }>()
  const calls = new Map<string, { count: number; time: number }>()
  let lift: number | null = null
  let gone: number | null = null
  let gl = 0
  let block = 0

  // A message comes as soon as the page has time for it.
  const { port1, port2 } = new MessageChannel()
  let last = performance.now()
  port1.onmessage = () => {
    const now = performance.now()
    if (lift === null) {
      block = Math.max(block, now - last)
      if (now - last > 100) blocks.push({ at: last, time: now - last })
      last = now
      setTimeout(() => { port2.postMessage(0) }, 0)
    }
  }
  port2.postMessage(0)

  new MutationObserver(() => {
    const root = document.getElementById('first')
    const now = performance.now()
    const share = Number(root?.style.getPropertyValue('--first-progress') ?? 0)
    if (share > (stages.at(-1)?.share ?? 0)) stages.push({ share, at: now })
    if (root?.dataset['phase'] === 'open') lift ??= now
    if (lift !== null && !root) gone ??= now
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'data-phase'] })

  const salted = (source: string) => {
    if (salt === 0) return source
    const isFragment = /gl_FragColor|out\s+(?:highp |mediump )?vec4\s+\w+;/.test(source) && !source.includes('gl_Position')
    return source.replace(/void main\s*\(\s*(?:void)?\s*\)\s*\{/, (start) => `${start} ${isFragment ? `if (gl_FragCoord.x < -${String(salt)}.0) discard;` : ''}`).replace(/(gl_Position\s*=[^;]*;)/, isFragment ? '$1' : `$1 gl_Position.x += position.x > ${String(1e9 + salt * 1000)}.0 ? 1.0 : 0.0;`)
  }

  const proto = WebGL2RenderingContext.prototype as unknown as Record<string, unknown>
  for (const name of Object.getOwnPropertyNames(proto)) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name)
    const own = descriptor?.value as unknown
    if (typeof own !== 'function' || name === 'constructor') continue
    proto[name] = function (this: WebGL2RenderingContext, ...values: unknown[]) {
      if (name === 'shaderSource') {
        const source = String(values[1])
        const shader = values[0] as WebGLShader
        sources.set(shader, { name: /#define SHADER_NAME (.*)/.exec(source)?.[1] ?? 'own', size: source.length, compile: 0 })
        values[1] = salted(source)
      }
      const start = performance.now()
      const result: unknown = Reflect.apply(own, this, values)
      const time = performance.now() - start
      if (lift !== null) return result
      gl += time
      const sum = calls.get(name) ?? { count: 0, time: 0 }
      calls.set(name, { count: sum.count + 1, time: sum.time + time })
      const [first] = values
      if (name === 'compileShader') {
        const source = sources.get(first as WebGLShader)
        if (source) source.compile += time
      } else if (name === 'linkProgram') {
        const shaders = (this.getAttachedShaders(first as WebGLProgram) ?? []).flatMap((shader) => sources.get(shader) ?? [])
        const sumOf = (key: 'size' | 'compile') => shaders.reduce((sum, each) => sum + each[key], 0)
        programs.set(first as WebGLProgram, { name: shaders[0]?.name ?? '', at: start, compile: sumOf('compile'), link: time, wait: 0, size: sumOf('size') })
      } else if (first instanceof WebGLProgram) {
        const program = programs.get(first)
        if (program) program.wait += time
      }
      return result
    }
  }
  Object.assign(window, {
    loadRecording: (): LoadRecording => ({
      stages, lift, gone, block, blocks, gl, programs: [...programs.values()],
      marks: performance.getEntriesByType('mark').map(({ name, startTime }) => ({ name, at: startTime })),
      calls: [...calls].map(([name, call]) => ({ name, ...call })).sort((a, b) => b.time - a.time),
    }),
  })
}
