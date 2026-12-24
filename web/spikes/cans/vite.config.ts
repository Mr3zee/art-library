import { fileURLToPath } from 'node:url'
import { mergeConfig } from 'vite'
import base from '../../vite.config.ts'
import { swapBooksForCans } from './swap.ts'

const web = fileURLToPath(new URL('../..', import.meta.url))

/** `SPIKE=cans` builds the room of the product with cans in place of the books. Without it, the build is the room of the product. */
export default mergeConfig(base, {
  root: web,
  plugins: process.env['SPIKE'] === 'cans' ? [swapBooksForCans()] : [],
})
