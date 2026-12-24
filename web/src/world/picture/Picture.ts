import { DoubleSide, GLSL3, Mesh, MeshBasicMaterial, NearestFilter, PlaneGeometry, ShaderMaterial, SRGBColorSpace, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three'
import type { PixelArea } from './areas.ts'
import { SceneWatch } from './SceneWatch.ts'

/** The points in each pixel that make the edges smooth. A canvas with smooth edges has the same number. */
const SAMPLES = 4

/** What the last frame cost, for the tests. */
export interface PictureCost {
  /** The part of the picture that the frame drew, from 0 to 1. */
  share: number
  areas: number
  /** The pictures of the shadows. Each one draws the things of the room again. */
  shadows: number
  drawCalls: number
  triangles: number
}

/**
 * The picture of the room. It stays on the graphics card between the frames, with its depths and with all points of its smooth edges. A frame
 * draws only the rectangles that change, with all things in them, so each pixel is the same as in a complete new picture.
 *
 * The canvas can't do this: a browser takes its picture away after each frame.
 */
export class Picture {
  readonly watch = new SceneWatch()
  /** For a comparison: each frame draws the complete picture. */
  isPlain = false
  /** The next frames leave the shadows as they are. The first frame without it has them all. */
  keepsShadows = false
  private areShadowsOld = false
  /** The room behind the veil without the veil, as pixels. Only the light of the veil changes while a book opens, so the room stays. */
  private readonly behind = new WebGLRenderTarget(1, 1, { depthBuffer: false, magFilter: NearestFilter, minFilter: NearestFilter })
  private isBehindOld = true
  /** The last frame drew the room behind the veil and the things in front of it one after the other. */
  hasTwoLayers = false
  private behindAreas: readonly PixelArea[] = []
  /** Draws `behind` into the picture. */
  readonly backdrop = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      glslVersion: GLSL3,
      uniforms: { behind: { value: this.behind.texture } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D behind; out vec4 color; void main() { color = texelFetch(behind, ivec2(gl_FragCoord.xy), 0); }',
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  cost: PictureCost = { share: 0, areas: 0, shadows: 0, drawCalls: 0, triangles: 0 }
  /** Draws only depths. */
  readonly cover = new MeshBasicMaterial({ colorWrite: false, side: DoubleSide })
  private readonly renderer: WebGLRenderer
  private readonly gl: WebGL2RenderingContext
  private readonly samples: number
  /** three.js draws to `points` through this target. It has the colors of the screen. */
  private readonly target: WebGLRenderTarget
  /** The points of the edges and the depths, and the complete picture. */
  private points: WebGLFramebuffer | null = null
  private pixels: WebGLFramebuffer | null = null
  private readonly stores: { colors: WebGLRenderbuffer; depths: WebGLRenderbuffer; pixels: WebGLRenderbuffer }
  private readonly size = new Vector2()
  private readonly next = new Vector2()

  /** @param isSmooth without it, the edges have steps, for a computer without a graphics card */
  constructor(renderer: WebGLRenderer, isSmooth: boolean) {
    this.renderer = renderer
    const gl = (this.gl = renderer.getContext() as WebGL2RenderingContext)
    this.samples = isSmooth ? Math.min(SAMPLES, Number(gl.getParameter(gl.MAX_SAMPLES))) : 0
    this.target = new WebGLRenderTarget(1, 1)
    this.target.texture.colorSpace = SRGBColorSpace
    // three.js then gives the target the tone mapping and the colors of the canvas, as for a headset.
    Object.assign(this.target, { isXRRenderTarget: true })
    this.backdrop.frustumCulled = false
    this.backdrop.renderOrder = -1000
    this.stores = { colors: gl.createRenderbuffer(), depths: gl.createRenderbuffer(), pixels: gl.createRenderbuffer() }
  }

  /**
   * Draws the parts that changed.
   *
   * @param isEmptied the canvas lost its picture, for example after a new size, so it needs it again
   */
  draw(scene: Scene, camera: Camera, isEmptied = false) {
    const { renderer, watch, next } = this
    renderer.getDrawingBufferSize(next)
    if (next.x === 0 || next.y === 0) return
    scene.updateMatrixWorld()
    if (camera.parent === null) camera.updateMatrixWorld()
    if (!this.size.equals(next)) this.resize(next)
    if (this.isPlain) watch.forget()
    watch.compare(scene, camera, next.x, next.y, renderer.toneMappingExposure)
    const { areas, hasNewShadows } = watch
    this.areShadowsOld ||= hasNewShadows
    const needsShadows = this.areShadowsOld && !this.keepsShadows
    if (needsShadows) {
      // The frames before this one left out the shadows of things that moved, and nobody knows where.
      if (!hasNewShadows) areas.addAll()
      this.areShadowsOld = false
    }
    this.hasTwoLayers = !this.isPlain && areas.pixels === next.x * next.y && watch.room.pixels < areas.pixels && watch.hasTwoLayers
    if (this.hasTwoLayers) {
      this.behindAreas = this.isBehindOld ? [{ left: 0, bottom: 0, right: next.x, top: next.y }] : [...watch.room.list]
      this.isBehindOld = false
    } else if (watch.room.list.length > 0) this.isBehindOld = true
    this.cost = { share: areas.pixels / (next.x * next.y), areas: areas.list.length, shadows: needsShadows ? watch.lights.length : 0, drawCalls: 0, triangles: 0 }
    if (areas.list.length === 0) {
      if (isEmptied) this.show()
      return
    }
    renderer.info.autoReset = false
    renderer.info.reset()
    this.work(scene, camera, needsShadows)
    renderer.info.autoReset = true
    this.cost.drawCalls = renderer.info.render.calls
    this.cost.triangles = renderer.info.render.triangles
    this.show()
  }

  private renewShadows(isNeeded: boolean) {
    this.renderer.shadowMap.needsUpdate = isNeeded
    // A light that nobody sees gets its shadows when it is visible. Its first light is a change of the complete picture.
    if (isNeeded) for (const { shadow } of this.watch.lights) shadow.needsUpdate = true
  }

  /** Only the veil and the things in front of it changed, and in some places the shadows on the room behind it. */
  private workInLayers(scene: Scene, camera: Camera, hasShadows: boolean) {
    const { renderer, watch, target, behind, behindAreas, backdrop, gl, size } = this
    if (behind.width !== size.x || behind.height !== size.y) behind.setSize(size.x, size.y)
    renderer.initRenderTarget(behind)
    const { __webglFramebuffer: store } = renderer.properties.get(behind) as { __webglFramebuffer: WebGLFramebuffer }
    let needsShadows = hasShadows
    for (const area of behindAreas) {
      this.renewShadows(needsShadows)
      needsShadows = false
      target.scissorTest = true
      target.scissor.set(area.left, area.bottom, area.right - area.left, area.top - area.bottom)
      renderer.setRenderTarget(target)
      watch.showLayer(false, area)
      renderer.render(scene, camera)
      watch.showAll()
    }
    renderer.setRenderTarget(null)
    this.copy(this.points, store, () => {
      for (const { left, bottom, right, top } of behindAreas) gl.blitFramebuffer(left, bottom, right, top, left, bottom, right, top, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    })
    target.scissorTest = false
    renderer.setRenderTarget(target)
    const hasCovers = watch.showCovers()
    if (hasCovers) {
      scene.overrideMaterial = this.cover
      renderer.render(scene, camera)
      scene.overrideMaterial = null
    }
    watch.showAll()
    this.renewShadows(needsShadows)
    watch.showLayer(true)
    scene.add(backdrop)
    renderer.autoClear = !hasCovers
    renderer.render(scene, camera)
    renderer.autoClear = true
    scene.remove(backdrop)
    watch.showAll()
    renderer.setRenderTarget(null)
    this.resolve([{ left: 0, bottom: 0, right: size.x, top: size.y }])
  }

  /** The work of the graphics card for one frame. */
  private work(scene: Scene, camera: Camera, hasShadows: boolean) {
    const { watch } = this
    if (this.hasTwoLayers) {
      this.workInLayers(scene, camera, hasShadows)
      return
    }
    const { list } = watch.areas
    for (const [index, area] of list.entries()) {
      this.renewShadows(hasShadows && index === 0)
      this.drawArea(scene, camera, area)
    }
    this.resolve(list)
  }

  /**
   * Repeats the work of the last frame until the graphics card has done it.
   *
   * @returns the time of one frame in milliseconds
   */
  time(scene: Scene, camera: Camera, times: number): number {
    const { gl, renderer: { state } } = this
    const pixel = new Uint8Array(4)
    const start = performance.now()
    for (let count = 0; count < times; count++) this.work(scene, camera, this.cost.shadows > 0)
    // The answer comes only after all of it.
    state.bindFramebuffer(gl.FRAMEBUFFER, this.samples > 0 ? this.pixels : this.points)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    state.bindFramebuffer(gl.FRAMEBUFFER, null)
    return (performance.now() - start) / times
  }

  private drawArea(scene: Scene, camera: Camera, area: PixelArea) {
    const { renderer, target, watch } = this
    target.scissorTest = !watch.areas.isWhole
    target.scissor.set(area.left, area.bottom, area.right - area.left, area.top - area.bottom)
    renderer.setRenderTarget(target)
    if (!watch.areas.isWhole) watch.showOnly(area)
    renderer.render(scene, camera)
    if (!watch.areas.isWhole) watch.showAll()
    renderer.setRenderTarget(null)
  }

  private resize(size: Vector2) {
    const { gl, renderer, stores, target, samples } = this
    const { x: width, y: height } = size
    this.size.copy(size)
    this.points ??= gl.createFramebuffer()
    this.pixels ??= gl.createFramebuffer()
    const store = (buffer: WebGLRenderbuffer, format: number, points: number) => {
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, points, format, width, height)
    }
    store(stores.pixels, gl.RGBA8, 0)
    store(stores.depths, gl.DEPTH_COMPONENT24, samples)
    if (samples > 0) store(stores.colors, gl.RGBA8, samples)
    gl.bindRenderbuffer(gl.RENDERBUFFER, null)
    const { state } = renderer
    state.bindFramebuffer(gl.FRAMEBUFFER, this.points)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, samples > 0 ? stores.colors : stores.pixels)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, stores.depths)
    state.bindFramebuffer(gl.FRAMEBUFFER, this.pixels)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, stores.pixels)
    state.bindFramebuffer(gl.FRAMEBUFFER, null)
    // Only the size of three.js. The target has no picture of its own.
    target.width = width
    target.height = height
    target.viewport.set(0, 0, width, height)
    // The types of three.js don't have this function for headsets.
    ;(renderer as unknown as { setRenderTargetFramebuffer: (target: WebGLRenderTarget, framebuffer: WebGLFramebuffer | null) => void }).setRenderTargetFramebuffer(target, this.points)
    this.isBehindOld = true
    this.watch.forget()
  }

  /** Mixes the points of the edges to pixels, only where they changed. */
  private resolve(areas: readonly PixelArea[]) {
    if (this.samples === 0) return
    const { gl, points, pixels } = this
    this.copy(points, pixels, () => {
      for (const { left, bottom, right, top } of areas) gl.blitFramebuffer(left, bottom, right, top, left, bottom, right, top, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    })
  }

  /** Gives the picture to the canvas. */
  private show() {
    const { gl, size, pixels, points, samples } = this
    this.copy(samples > 0 ? pixels : points, null, () => {
      gl.blitFramebuffer(0, 0, size.x, size.y, 0, 0, size.x, size.y, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    })
  }

  private copy(from: WebGLFramebuffer | null, to: WebGLFramebuffer | null, blit: () => void) {
    const { gl, renderer: { state } } = this
    state.setScissorTest(false)
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, from)
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to)
    blit()
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null)
  }

  get hasSmoothEdges(): boolean {
    return this.samples > 0
  }

  /** A part of the picture as bytes, or all of it, for the tests. The first row is the lowest one. */
  read(x = 0, y = 0, width = this.size.x, height = this.size.y): Uint8Array {
    const { gl, renderer: { state } } = this
    const bytes = new Uint8Array(width * height * 4)
    state.bindFramebuffer(gl.FRAMEBUFFER, this.samples > 0 ? this.pixels : this.points)
    gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes)
    state.bindFramebuffer(gl.FRAMEBUFFER, null)
    return bytes
  }

  /**
   * Compares the picture with a complete new one, for the tests.
   *
   * @returns the number of the values that differ, the largest difference, and the place of the differences in pixels
   */
  compareWithPlain(scene: Scene, camera: Camera) {
    const kept = this.read()
    this.watch.forget()
    this.draw(scene, camera, true)
    const plain = this.read()
    let [count, most] = [0, 0]
    const place = { left: Infinity, bottom: Infinity, right: -1, top: -1 }
    for (let index = 0; index < plain.length; index++) {
      const difference = Math.abs((kept[index] ?? 0) - (plain[index] ?? 0))
      if (difference === 0 || index % 4 === 3) continue
      count++
      most = Math.max(most, difference)
      const pixel = index >> 2
      const [x, y] = [pixel % this.size.x, Math.floor(pixel / this.size.x)]
      Object.assign(place, { left: Math.min(place.left, x), bottom: Math.min(place.bottom, y), right: Math.max(place.right, x), top: Math.max(place.top, y) })
    }
    return { count, most, place }
  }

  dispose() {
    const { gl, stores } = this
    for (const buffer of Object.values(stores)) gl.deleteRenderbuffer(buffer)
    for (const each of [this.points, this.pixels]) gl.deleteFramebuffer(each)
    this.target.dispose()
    this.behind.dispose()
    this.backdrop.geometry.dispose()
    this.backdrop.material.dispose()
    this.cover.dispose()
  }
}
