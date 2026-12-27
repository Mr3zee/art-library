/** The keys that move the focus or press a thing with it. */
const KEYS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Enter', ' '])

const isField = (target: EventTarget | null) => target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement

/**
 * `data-keys` is on the root element while the reader moves with the keyboard. The marks for the focus show only then. `:focus-visible` isn't
 * enough: a browser also matches it when a script moves the focus after a press of the pointer, and on each field with a text.
 */
export function watchKeyboard(root: HTMLElement = document.documentElement) {
  const events = { capture: true, passive: true }
  window.addEventListener('keydown', ({ key, target }) => {
    // In a field, all keys except Tab belong to the text.
    if (KEYS.has(key) && (key === 'Tab' || !isField(target))) root.dataset['keys'] = ''
  }, events)
  window.addEventListener('pointerdown', () => { delete root.dataset['keys'] }, events)
}
