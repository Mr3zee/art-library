/** The keys that move the focus or press a thing with it. */
const KEYS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Enter', ' '])

const isField = (target: EventTarget | null) => target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement

let isMoving = false
const listeners = new Set<(isMoving: boolean) => void>()

/** The reader moves with the keyboard right now. Each mark of the focus asks this (P-215), also the ones in the 3D scene. */
export const isMovingWithKeyboard = (): boolean => isMoving

/** Calls `listener` when the reader changes from the pointer to the keyboard, or back. Returns the function that ends it. */
export function onKeyboardChange(listener: (isMoving: boolean) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Starts to watch the keys and the pointer. `data-keys` is on the root element while the reader moves with the keyboard. The marks for the
 * focus show only then. `:focus-visible` isn't enough: a browser also matches it when a script moves the focus after a press of the pointer,
 * and on each field with a text.
 */
export function watchKeyboard() {
  const events = { capture: true, passive: true }
  window.addEventListener('keydown', ({ key, target }) => {
    // In a field, all keys except Tab belong to the text.
    if (KEYS.has(key) && (key === 'Tab' || !isField(target))) change(true)
  }, events)
  window.addEventListener('pointerdown', () => { change(false) }, events)
}

function change(next: boolean) {
  if (isMoving === next) return
  isMoving = next
  document.documentElement.toggleAttribute('data-keys', next)
  for (const listener of listeners) listener(next)
}
