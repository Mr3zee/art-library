/** The file format of WebP: chunks with a name, a length, and an even number of bytes. */
interface Chunk {
  name: string
  data: Buffer
}

function readChunks(file: Buffer): Chunk[] {
  if (file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WEBP') throw new Error('This is no WebP picture.')
  const chunks: Chunk[] = []
  for (let at = 12; at + 8 <= file.length; ) {
    const length = file.readUInt32LE(at + 4)
    chunks.push({ name: file.toString('latin1', at, at + 4), data: file.subarray(at + 8, at + 8 + length) })
    at += 8 + length + (length % 2)
  }
  return chunks
}

function writeChunk({ name, data }: Chunk): Buffer {
  const head = Buffer.alloc(8)
  head.write(name, 0, 'latin1')
  head.writeUInt32LE(data.length, 4)
  return Buffer.concat([head, data, Buffer.alloc(data.length % 2)])
}

const uint24 = (value: number) => Buffer.from([value & 255, (value >> 8) & 255, (value >> 16) & 255])

const ANIMATION = 0x02
/** The frame covers the one before, without a mix. */
const NO_BLEND = 0x02

/** One picture of an animated WebP: a complete WebP file without transparency for a part of the picture. The other parts stay as they are. */
export interface Frame {
  file: Buffer
  /** Even numbers, because the file has the half of them. */
  x: number
  y: number
  width: number
  height: number
  milliseconds: number
}

/** Joins frames to an animated WebP that repeats without an end. The browser makes the pictures, so this needs no other package. */
export function animate(frames: readonly Frame[], width: number, height: number): Buffer {
  const sizeOf = (width: number, height: number) => Buffer.concat([uint24(width - 1), uint24(height - 1)])
  const parts = frames.map(({ file, x, y, width, height, milliseconds }) => {
    const picture = readChunks(file).filter(({ name }) => name === 'VP8 ' || name === 'VP8L')
    if (picture.length !== 1) throw new Error('A frame has no picture, or more than one.')
    if (x % 2 !== 0 || y % 2 !== 0) throw new Error('A frame starts at an odd pixel.')
    return writeChunk({ name: 'ANMF', data: Buffer.concat([uint24(x / 2), uint24(y / 2), sizeOf(width, height), uint24(milliseconds), Buffer.from([NO_BLEND]), ...picture.map(writeChunk)]) })
  })
  const body = Buffer.concat([
    Buffer.from('WEBP', 'latin1'),
    writeChunk({ name: 'VP8X', data: Buffer.concat([Buffer.from([ANIMATION, 0, 0, 0]), sizeOf(width, height)]) }),
    // The color of the ground, and 0 for no last round.
    writeChunk({ name: 'ANIM', data: Buffer.from([0x88, 0x8b, 0x8d, 255, 0, 0]) }),
    ...parts,
  ])
  return writeChunk({ name: 'RIFF', data: body })
}
