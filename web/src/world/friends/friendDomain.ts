/** The domain in a complete address, or `null` for an address without one. */
export const inDomain = (address: string | null | undefined): string | null => {
  const at = address?.lastIndexOf('@') ?? -1
  return address == null || at < 0 || at === address.length - 1 ? null : address.slice(at + 1)
}
