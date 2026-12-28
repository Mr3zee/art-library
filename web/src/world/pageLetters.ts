/**
 * The width of a text with the font of the context, in its real size. Only for words that the browser itself sets on a page: it rounds them in the same
 * way there, so the layout must count with the rounded letters. All other texts use `letters.ts`.
 */
export const widthOnPage = (context: CanvasRenderingContext2D, text: string): number => context.measureText(text).width
