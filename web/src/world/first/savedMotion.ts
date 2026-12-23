/**
 * The setting "Motion" in the drawer, before the code of the room is there: `true` for calm, `false` for lively, and `null` for
 * the setting of the device. `SettingsStore` of `shared/client` writes it.
 */
export function savedMotion(): boolean | null {
  try {
    return { REDUCED: true, FULL: false }[localStorage.getItem('art-library.motion') ?? ''] ?? null
  } catch {
    // The user blocks the data of the site.
    return null
  }
}
