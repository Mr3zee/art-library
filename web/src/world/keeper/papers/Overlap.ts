import type { Point } from '../../papers/cutOut.ts'
import type { KeeperSide } from '../KeeperSide.ts'

type Outlines = readonly (readonly Point[])[]

/**
 * Which paper in the hand is in front of which words. The words of the page are over the whole 3D scene, so each of them has holes where a paper lies in
 * front of it: the pages of the ledger below both papers, the strip below the envelope, and the envelope while it is behind the strip.
 */
export class Overlap {
  private readonly side: KeeperSide | null
  private strip: Outlines = []
  private envelope: Outlines = []
  private isEnvelopeBehind = false
  private readonly cuts: Record<'strip' | 'envelope', ((holes: Outlines) => void) | null> = { strip: null, envelope: null }

  constructor(side: KeeperSide | null) {
    this.side = side
  }

  /** @param cut cuts these outlines out of the words of the paper. @returns the function that ends it */
  listen(paper: 'strip' | 'envelope', cut: (holes: Outlines) => void): () => void {
    this.cuts[paper] = cut
    return () => { this.cuts[paper] = null }
  }

  setStrip(outlines: Outlines) {
    this.strip = outlines
    this.show()
  }

  setEnvelope(outlines: Outlines, isBehind: boolean) {
    this.envelope = outlines
    this.isEnvelopeBehind = isBehind
    this.show()
  }

  /** The rubber hides the words of the pages, and the reader still reaches the strips below it. @param outline `null` when it is away */
  setRubber(outline: readonly Point[] | null) {
    this.side?.ledger.setRubber(outline)
    this.side?.ledgerChanged()
  }

  private show() {
    this.cuts.strip?.(this.isEnvelopeBehind ? [] : this.envelope)
    this.cuts.envelope?.(this.isEnvelopeBehind ? this.strip : [])
    this.side?.ledger.setCovered([...this.strip, ...this.envelope])
    this.side?.ledgerChanged()
  }
}
