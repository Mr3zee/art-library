import { BackSide, BufferGeometry, Light, Mesh, MeshDepthMaterial, PerspectiveCamera, Scene, Sphere, SpotLight, Texture, WebGLRenderTarget, type BufferAttribute, type InterleavedBufferAttribute, type Object3D, type WebGLRenderer } from 'three'

/** A part can come in a frame of a motion that sends something of its own too. The budget of a frame is 750,000 bytes. */
export const PART_BYTES = 350_000

type Numbers = BufferAttribute | InterleavedBufferAttribute

/** Something that the graphics card gets at once: numbers of the points of a form, or its triangles. */
interface Step {
  bytes: number
  numbers: Numbers | null
  geometry: BufferGeometry
}

/** The version of everything that a loader gave to the graphics card. The same version doesn't go there again. */
export type SentForms = WeakMap<object, number>

const bytesOf = (numbers: Numbers) => ('data' in numbers ? numbers.data.array : numbers.array).byteLength

const versionOf = ({ numbers, geometry }: Step): readonly [thing: object, version: number] => {
  if (!numbers) return [geometry, geometry.index?.version ?? 0]
  const own = 'data' in numbers ? numbers.data : numbers
  return [own, own.version]
}

/** The steps that the graphics card doesn't have yet. */
export const newOf = (steps: readonly Step[], sent: SentForms): Step[] =>
  steps.filter((step) => {
    const [thing, version] = versionOf(step)
    return sent.get(thing) !== version
  })

/** The points of the forms. They need no shader. */
export const pointsOf = (forms: readonly BufferGeometry[]): Step[] =>
  forms.flatMap((geometry) => Object.values(geometry.attributes).map((numbers) => ({ bytes: bytesOf(numbers), numbers, geometry })))

/** The triangles of the forms. three.js gives them to the graphics card only in a drawing, after the points. */
export const trianglesOf = (forms: readonly BufferGeometry[]): Step[] =>
  forms.map((geometry) => ({ bytes: geometry.index ? bytesOf(geometry.index) : 0, numbers: null, geometry }))

/** The forms of all things, each one time. */
export function formsOf(things: readonly Object3D[]): BufferGeometry[] {
  const forms = new Set<BufferGeometry>()
  for (const thing of things) thing.traverse((part) => { if (part instanceof Mesh) forms.add(part.geometry as BufferGeometry) })
  return [...forms]
}

/** Divides the work into parts of up to `PART_BYTES`. One list of numbers is never divided, so a very large one is a part of its own. */
export function partsOf(steps: readonly Step[]): Step[][] {
  const parts: Step[][] = []
  let bytes = Infinity
  for (const step of steps) {
    if (bytes + step.bytes > PART_BYTES) {
      parts.push([])
      bytes = 0
    }
    parts.at(-1)?.push(step)
    bytes += step.bytes
  }
  return parts
}

/** A light that needs the same shaders. Its place and its color change no shader. */
function standIn(light: Light): Light {
  const other = light instanceof SpotLight ? new SpotLight() : light.clone(false)
  if (light instanceof SpotLight && other instanceof SpotLight) other.map = light.map
  other.castShadow = light.castShadow
  other.visible = light.visible
  return other
}

/**
 * Gives the forms of a room to the graphics card before the reader sees them. three.js sends a form when a frame shows it for the first time, and then the
 * first can that opened sent all of its forms in one frame.
 *
 * Nothing of this is in a picture: the card gets the points of an invisible thing, and draws no triangle of the forms. The shader is the one of the shadows,
 * which each room has already. three.js makes another shader for another number of lights, so the loader has the lights of the room.
 */
export class FormLoader {
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera()
  private readonly target = new WebGLRenderTarget(1, 1)
  /**
   * It is like the material for the shadow of a thing with a picture. three.js counts another side, or no picture, as another shader. No shader reads the
   * empty picture, so it stays here.
   */
  private readonly material = new MeshDepthMaterial({ side: BackSide, map: new Texture() })
  /** It has the points of other forms for a moment. */
  private readonly probe = new BufferGeometry()
  private readonly mesh: Mesh
  private readonly sent: SentForms

  /**
   * @param room the scene that the shaders of the room are for
   * @param sent what the loaders before this one sent. This one adds its own forms.
   */
  constructor(renderer: WebGLRenderer, room: Object3D, sent: SentForms) {
    this.renderer = renderer
    this.sent = sent
    this.probe.boundingSphere = new Sphere()
    this.mesh = new Mesh(this.probe, this.material)
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
    room.traverse((part) => { if (part instanceof Light) this.scene.add(standIn(part)) })
  }

  /**
   * Loads the forms in parts: the points while the shaders of the room compile, and then the triangles.
   *
   * @param listForms the forms that the room has now. It can get others while this waits.
   * @param shaders ends when the shaders of the room are ready
   * @param pause waits before the next part, and returns `false` when nobody needs the forms any more
   */
  async load(listForms: () => readonly BufferGeometry[], shaders: Promise<void>, pause: () => Promise<boolean>) {
    const send = async (steps: readonly Step[]) => {
      for (const part of partsOf(newOf(steps, this.sent))) {
        if (!(await pause())) return false
        // A form that the room gave up meanwhile would stay on the graphics card.
        const forms = new Set(listForms())
        this.send(part.filter(({ geometry }) => forms.has(geometry)))
      }
      return true
    }
    const isThere = await send(pointsOf(listForms()))
    await shaders
    if (isThere) await send(trianglesOf(listForms()))
    this.dispose()
  }

  /**
   * The work for forms that come later, when the shaders are there. The caller does one part in each frame, and then calls `dispose`.
   */
  partsFor(forms: readonly BufferGeometry[]): (() => void)[] {
    return [...partsOf(pointsOf(forms)), ...partsOf(trianglesOf(forms))].map((part) => () => { this.send(part) })
  }

  private send(part: readonly Step[]) {
    const { probe, material, mesh } = this
    material.visible = false
    mesh.geometry = probe
    part.forEach(({ numbers }, place) => { if (numbers) probe.setAttribute(`numbers${String(place)}`, numbers) })
    this.render()
    for (const name of Object.keys(probe.attributes)) probe.deleteAttribute(name)
    material.visible = true
    for (const step of part) {
      if (!step.numbers) this.sendTriangles(step.geometry)
      this.sent.set(...versionOf(step))
    }
  }

  private sendTriangles(geometry: BufferGeometry) {
    const { boundingSphere, drawRange: { start, count } } = geometry
    geometry.setDrawRange(0, 0)
    // Without a sphere, three.js finds one from all points. For a form that changes later, it would be the wrong one.
    geometry.boundingSphere = this.probe.boundingSphere
    this.mesh.geometry = geometry
    this.render()
    geometry.boundingSphere = boundingSphere
    geometry.setDrawRange(start, count)
  }

  private render() {
    const { renderer, target, scene, camera } = this
    const { info } = renderer
    const { calls, triangles } = info.render
    const { autoReset } = info
    const { needsUpdate } = renderer.shadowMap
    const before = renderer.getRenderTarget()
    info.autoReset = false
    renderer.shadowMap.needsUpdate = false
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    renderer.setRenderTarget(before)
    renderer.shadowMap.needsUpdate = needsUpdate
    // The tests read the cost of the last frame there.
    Object.assign(info.render, { calls, triangles })
    info.autoReset = autoReset
  }

  /** The probe has no points of a form now, so the forms stay on the graphics card. */
  dispose() {
    for (const each of [this.probe, this.material, this.target]) each.dispose()
  }
}
