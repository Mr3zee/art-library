/**
 * The only way into the keeper's side of the desk. ESLint allows this import in `World.tsx` only, and no other file of
 * this folder can be imported from outside. The objects load with `import()`, only for an administrator.
 */
export { keeperScript } from './keeperScript.ts'
export { useKeeper } from './useKeeper.tsx'
