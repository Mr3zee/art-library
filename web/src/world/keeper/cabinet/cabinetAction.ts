/** The three actions of the key cabinet, see `KeyAction` in `shared/client`. */
export const CABINET_ACTIONS = ['CONFIRM_COPY', 'REPLACE', 'FINISH_REPLACEMENT'] as const
export type CabinetAction = (typeof CABINET_ACTIONS)[number]
