/** Always the same number from -1 to 1 for a name. */
function wobbleOf(name: string, seed: number): number {
  let value = 2166136261 ^ (seed * 7919)
  for (const letter of name) value = Math.imul(value ^ (letter.codePointAt(0) ?? 0), 16777619)
  // The last letter alone changes only the low bits.
  value = Math.imul(value ^ (value >>> 15), 2246822519)
  return (((value ^ (value >>> 13)) >>> 0) / 0xffffffff) * 2 - 1
}

/** The tick that a hand writes into a box of 14 units at (2.5, 3.5). Each box has its own one, and it is the same on each paper with this box. */
export function tickOf(name: string): { line: string; width: number } {
  const at = (value: number, most: number, seed: number) => (value + most * wobbleOf(name, seed)).toFixed(2)
  const low = `${at(9, 0.9, 1)} ${at(15.6, 0.7, 2)}`
  return {
    line: `M${at(4.8, 0.8, 3)} ${at(10.4, 1.2, 4)} C ${at(6.8, 0.5, 5)} ${at(12, 0.7, 6)}, ${at(8, 0.4, 7)} ${at(14, 0.6, 8)}, ${low} C ${at(10.6, 0.7, 9)} ${at(10, 1.2, 10)}, ${at(14, 1, 11)} ${at(5, 0.9, 12)}, ${at(18.8, 1.3, 13)} ${at(1.7, 1.3, 14)}`,
    width: Number(at(2.35, 0.3, 15)),
  }
}
