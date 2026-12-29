import { Mesh, type Camera, type Material, type Object3D, type Scene, type WebGLRenderer, type WebGLRenderTarget } from 'three'

/** The names of the extension `KHR_parallel_shader_compile`. TypeScript doesn't know them. */
const COMPLETION_STATUS = 0x91b1
/** The time between two questions, in milliseconds. */
const PAUSE = 6

const pause = () => new Promise((resolve) => setTimeout(resolve, PAUSE))

/** Lets the page answer an input. A timer would wait for 4 ms each time. */
export const nextTask = () => new Promise<void>((resolve) => {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = () => {
    port1.close()
    resolve()
  }
  port2.postMessage(null)
})

/** Asks until the answer is yes. After a loss of the graphics card, it doesn't wait. */
async function until(gl: WebGL2RenderingContext, isDone: () => boolean) {
  while (!gl.isContextLost() && !isDone()) await pause()
}

/**
 * Waits until the graphics card has done all calls so far. The page stays alive. A call that reads an answer, for example `getProgramInfoLog`
 * or `readPixels`, would stop the page for the same time.
 */
export async function graphicsDone(renderer: WebGLRenderer) {
  const gl = renderer.getContext() as WebGL2RenderingContext
  const mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  if (!mark) return
  gl.flush()
  await until(gl, () => gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.UNSIGNALED)
  gl.deleteSync(mark)
}

/** So many shaders wait for the graphics card at a time. Firefox stops the page when the sources of about 20 of them wait. */
const IN_FLIGHT = 3

interface Job {
  object: Object3D
  camera: Camera
  /** The material that the object has for this shader. A function changes a shared material just before. */
  material: Material | (() => Material) | null
  /** The lights and the surroundings of the object. */
  scene: Scene | null
  /** The picture that the object is drawn to. The screen has other colors, so it needs other shaders. */
  target: WebGLRenderTarget | null
}

/**
 * Compiles shaders while the page stays alive. `add` only remembers what to compile, and `finish` does it.
 *
 * Chromium and Safari compile in the background and say when a program is ready. Firefox doesn't say it. There, a mark after each program
 * shows how far the graphics card is.
 */
export class PatientCompiler {
  private readonly renderer: WebGLRenderer
  private readonly gl: WebGL2RenderingContext
  private readonly canAsk: boolean
  private readonly jobs: Job[] = []

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer
    this.gl = renderer.getContext() as WebGL2RenderingContext
    this.canAsk = renderer.extensions.has('KHR_parallel_shader_compile')
  }

  /** Without a material, the object and its children have their own ones. With a material, the job is only for the object itself. */
  add(object: Object3D, camera: Camera, { material = null, scene = null, target = null }: Partial<Omit<Job, 'object' | 'camera'>> = {}) {
    this.jobs.push({ object, camera, material, scene, target })
  }

  /**
   * @param onPart gets the part of the shaders that are ready, from 0 to 1. The page at its start has it, and no input to answer, so its first shaders start in
   *   one task. Without it, the reader uses the page, and each shader has a task for itself.
   * @param canGoOn waits before each shader, and returns `false` when nobody needs the shaders any more
   */
  async finish(onPart?: (share: number) => void, canGoOn?: () => Promise<boolean>) {
    const { gl, jobs } = this
    const waiting: (() => boolean)[] = []
    for (const [index, job] of jobs.entries()) {
      if (canGoOn && !(await canGoOn())) return
      const isReady = this.start(job)
      if (isReady) {
        waiting.push(isReady)
        if (!onPart) await nextTask()
      }
      while (waiting.length > (index === jobs.length - 1 ? 0 : IN_FLIGHT - 1)) {
        await until(gl, waiting[0] ?? (() => true))
        waiting.shift()
        onPart?.((index + 1 - waiting.length) / jobs.length)
      }
      if (gl.isContextLost()) return
    }
    jobs.length = 0
    // three.js asks each program for its uniforms before the first drawing. Between the drawings, each question would wait for all of them.
    for (const program of this.programs) {
      program.getUniforms()
      program.getAttributes()
    }
  }

  private get programs() {
    return this.renderer.info.programs ?? []
  }

  /** @returns a question whether the shader is ready, or `null` when it isn't a new one */
  private start({ object, camera, material, scene, target }: Job): (() => boolean) | null {
    const { renderer, gl, canAsk } = this
    const known = this.programs.length
    const own = object instanceof Mesh ? (object.material as Material) : null
    const { children } = object
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    if (material && object instanceof Mesh) {
      object.material = typeof material === 'function' ? material() : material
      // three.js also compiles the children, with their own materials. Those are for the screen, and in the picture of a shadow they are wrong.
      object.children = []
    }
    renderer.compile(object, camera, scene)
    if (object instanceof Mesh) object.material = own
    object.children = children
    renderer.setRenderTarget(before)
    const started = this.programs.slice(known).map(({ program }) => program as WebGLProgram)
    if (started.length === 0) return null
    if (canAsk) return () => started.every((program) => gl.getProgramParameter(program, COMPLETION_STATUS) !== false)
    const mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    gl.flush()
    return () => mark === null || gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.UNSIGNALED
  }
}
