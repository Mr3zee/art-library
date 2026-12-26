/** The keys that move the focus. Letters, Enter, and Escape also come from a reader who otherwise uses the pointer. */
const MOVING_KEYS = new Set(['Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'])

let isMoving = false
const listeners = new Set<(isMoving: boolean) => void>()

/**
 * The reader moves with the keyboard right now: the last key that moves the focus came after the last press of the pointer. Each mark of the
 * focus asks this (P-215). The styles ask `:root[data-keyboard]`. `:focus-visible` isn't enough: a browser also shows it after a click, when a
 * script moves the focus.
 */
export const isMovingWithKeyboard = (): boolean => isMoving

/** Calls `listener` when the reader changes from the pointer to the keyboard, or back. Returns the function that ends it. */
export function onKeyboardChange(listener: (isMoving: boolean) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Starts to watch the keys and the pointer. The page calls it one time, before its first element. */
export function watchKeyboard() {
  // No element can hide an event from the window here.
  window.addEventListener('keydown', (event) => {
    if (movesFocus(event)) change(true)
  }, true)
  window.addEventListener('pointerdown', () => {
    change(false)
  }, true)
}

/** In a text field, the arrow keys move the caret. On a Mac, Safari goes to a button with Option and Tab. */
function movesFocus({ key, ctrlKey, metaKey, altKey, target }: KeyboardEvent): boolean {
  if (ctrlKey || metaKey || !MOVING_KEYS.has(key)) return false
  return key === 'Tab' || !altKey && !(target instanceof HTMLElement && target.matches('input, textarea, [contenteditable]'))
}

function change(next: boolean) {
  if (isMoving === next) return
  isMoving = next
  document.documentElement.toggleAttribute('data-keyboard', next)
  for (const listener of listeners) listener(next)
}
