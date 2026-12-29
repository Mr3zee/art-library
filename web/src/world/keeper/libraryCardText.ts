import type { LibraryCardView } from 'art-library-client'
import { cardCopy, cardEndpoint, cardOwnAddress, cardProxy, putBackWord, versionText } from './words.ts'
import { LIBRARY_CARD } from './libraryCardForm.ts'

/** A line of the card. Its place and the size of its letters are in millimeters from the left upper corner of the card. */
export interface CardLine {
  name: 'name' | 'address' | 'own' | 'endpoint' | 'version' | 'proxy' | 'copy' | 'back'
  text: string
  left: number
  top: number
  width: number
  height: number
  size: number
  lines: number
}

const EDGE = 3
const WIDE = { left: EDGE, width: LIBRARY_CARD.width - 2 * EDGE } as const
/** The reader reads the name and the address on the desk, and the small print in the hand. */
const SMALL = 3.3

/** The end of each address of this library. */
export const addressEnd = (domain: string) => `@${domain}`

/** What is printed on the card. A library without a domain has no address, and `federation` can be away: then these lines aren't there. */
export function linesOf({ name, domain, ownAddress, endpoint, endpointsVersion, proxy }: Pick<LibraryCardView, 'name' | 'domain' | 'ownAddress' | 'endpoint' | 'endpointsVersion' | 'proxy'>, version: string): CardLine[] {
  const problem = cardProxy(proxy ?? null)
  const lines: (CardLine | null)[] = [
    { name: 'name', text: name, ...WIDE, top: 2.6, height: 11, size: 9, lines: 1 },
    domain == null ? null : { name: 'address', text: addressEnd(domain), ...WIDE, top: 13.6, height: 9.4, size: 8, lines: 1 },
    endpoint == null ? null : { name: 'endpoint', text: cardEndpoint(endpoint, endpointsVersion ?? 0), ...WIDE, top: 23, height: 8, size: SMALL, lines: 2 },
    ownAddress == null ? null : { name: 'own', text: cardOwnAddress(ownAddress), ...WIDE, top: 31, height: 4, size: SMALL, lines: 1 },
    problem === null ? null : { name: 'proxy', text: problem, ...WIDE, top: 35, height: 11.6, size: SMALL, lines: 3 },
    { name: 'version', text: versionText(version), left: 27, width: LIBRARY_CARD.width - 54, top: 46.6, height: 4, size: SMALL, lines: 1 },
    ownAddress == null ? null : { name: 'copy', text: cardCopy(), left: EDGE, width: 18, top: 46.6, height: 4.6, size: 3.6, lines: 1 },
    { name: 'back', text: putBackWord(), left: LIBRARY_CARD.width - EDGE - 24, width: 24, top: 46.6, height: 4.6, size: 3.6, lines: 1 },
  ]
  return lines.filter((line) => line !== null)
}
