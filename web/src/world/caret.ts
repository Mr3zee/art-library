const isText = (element: Element | null) => element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement

/**
 * Takes the caret away after the focus left a text field. Otherwise the caret stays at a place without letters, and Chrome looks through all
 * elements of the hidden list for a better one. With 2,000 books, it needs 4 ms for this in each frame in which a paper moves.
 *
 * Text that the reader marked stays marked.
 */
export function forgetOldCarets(): () => void {
  const forget = () => {
    // The browser tells the new focus after the event.
    queueMicrotask(() => {
      const selection = document.getSelection()
      if (selection && selection.type !== 'Range' && !isText(document.activeElement)) selection.removeAllRanges()
    })
  }
  document.addEventListener('focusin', forget)
  document.addEventListener('focusout', forget)
  return () => {
    document.removeEventListener('focusin', forget)
    document.removeEventListener('focusout', forget)
  }
}
