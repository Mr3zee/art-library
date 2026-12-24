/** While an element moves, its buttons move under the pointer. So a press does nothing until they are at their place. */
export function holdStill(element: HTMLElement, motion: Animation) {
  element.style.pointerEvents = 'none'
  const end = () => {
    element.style.pointerEvents = ''
  }
  motion.finished.then(end, end)
}
