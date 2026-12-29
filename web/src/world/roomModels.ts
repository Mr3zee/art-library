import { createBookcaseViewModel, createCrateViewModel, createDeliveryViewModel, createOldShelvesViewModel, createShelvesViewModel } from 'art-library-client'
import { shelfGatewayOf } from '../gateway.ts'
import { formats } from '../texts/texts.ts'

/** The view models of the things that belong to one room: its shelves, its crate, its waiting lists, its labels, and its ring with old labels. */
export type RoomModels = ReturnType<typeof createModels>

function createModels(wing: string) {
  const gateway = shelfGatewayOf(wing)
  // A list has only books. The other rooms have a model without a list.
  const models = {
    bookcase: createBookcaseViewModel(gateway, formats().compare),
    crate: createCrateViewModel(gateway),
    delivery: createDeliveryViewModel(gateway),
    shelves: createShelvesViewModel(gateway),
    oldShelves: createOldShelvesViewModel(gateway),
  }
  // A view model starts with its first subscriber. The library of the next room must be there before the reader goes there.
  for (const model of Object.values(models)) model.subscribe(() => undefined)
  return models
}

const known = new Map<string, RoomModels>()

/**
 * The first call for a wing loads its library. The view models stay until the page closes, so a reader who comes back sees the room as it was.
 *
 * @param wing `BOOKS`, `VIDEO`, or `GAMES`
 */
export function modelsOf(wing: string): RoomModels {
  const models = known.get(wing) ?? createModels(wing)
  known.set(wing, models)
  return models
}
