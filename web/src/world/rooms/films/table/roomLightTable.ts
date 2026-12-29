import type { Engine } from '../../../Engine.ts'
import type { LightTableHost } from '../../../films/lightTableHost.ts'
import type { RoomTable, TableListener } from '../../../films/roomTable.ts'
import { LOAD, TableObject } from './TableObject.ts'

/** Builds the light table below the floor. At rest, it isn't in the room, so it costs nothing there. */
export function bringTable(engine: Engine, host: LightTableHost, { onReady, onHome }: TableListener): RoomTable {
  const { materials, motor, room, objects: { lift, lamp } } = engine
  const table = new TableObject({ materials, lift, lamp, motor, host, wheelLeft: room.cart.left })
  Object.assign(table, { onReady, onHome, onMove: engine.changeShadows })
  const remove = engine.addExtra(LOAD, table)
  void engine.loadThing(table.group).then(() => { table.loaded() })
  return {
    come: () => { table.come() },
    goHome: () => { table.goHome() },
    setPart: (part, isAtOnce) => { table.setPart(part, isAtOnce) },
    changePicture: (swap) => { table.changePicture(swap) },
    pictureRect: (ratio) => table.pictureRect(ratio),
    bodyRect: () => table.bodyRect(),
    dispose: remove,
  }
}
