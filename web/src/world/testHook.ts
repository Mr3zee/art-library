import type { Engine } from './Engine.ts'

/** The measured values of the scene, for the tests with demo data. */
export interface RoomProbe {
  frames: number
  drawCalls: number
  triangles: number
  textures: number
  geometries: number
  books: number
  isMoving: boolean
  scroll: { bookcase: number; cart: number; limit: number }
  atlas: { width: number; height: number; painted: number }
  engine: Engine
}

export function exposeForTests(engine: Engine) {
  if (import.meta.env['VITE_GATEWAY'] !== 'demo' && !import.meta.env.DEV) return
  const probe = {
    get frames() {
      return engine.frames
    },
    get drawCalls() {
      return engine.renderer.info.render.calls
    },
    get triangles() {
      return engine.renderer.info.render.triangles
    },
    get textures() {
      return engine.renderer.info.memory.textures
    },
    get geometries() {
      return engine.renderer.info.memory.geometries
    },
    get books() {
      return engine.field.visible.length
    },
    get isMoving() {
      return engine.motor.isMoving
    },
    get scroll() {
      const { bookcase, cart } = engine.scrollers
      return { bookcase: bookcase.position, cart: cart.position, limit: bookcase.limit }
    },
    get atlas() {
      return { ...engine.atlas.size, painted: engine.atlas.painted }
    },
    engine,
  } satisfies RoomProbe
  Object.assign(window, { room: probe })
}
