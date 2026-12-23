import { rmSync } from 'node:fs'

/** Vite keeps the Kotlin package in this directory. The path is fixed, so the script can't delete anything else. */
rmSync(new URL('../node_modules/.vite', import.meta.url), { recursive: true, force: true })
