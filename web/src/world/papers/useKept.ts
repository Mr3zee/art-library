import { useState } from 'react'

/** The last value that isn't `null`: the text of a paper that goes away. */
export function useKept<T>(value: T | null | undefined): T | null {
  const [kept, setKept] = useState<T | null>(value ?? null)
  if (value !== null && value !== undefined && value !== kept) setKept(value)
  return value ?? kept
}
