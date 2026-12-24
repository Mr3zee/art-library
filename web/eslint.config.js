import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { texts } from './scripts/lintTexts.js'

export default defineConfig([
  // A spike is a measurement, and no product file imports it.
  globalIgnores(['dist', '**/*.gen.ts', 'spikes']),
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      tseslint.configs.strictTypeChecked,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              importNames: ['Activity'],
              message: 'A hidden <Activity> closes the view models of its components.',
            },
          ],
        },
      ],
    },
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['scripts/*.js'],
    languageOptions: { globals: globals.node },
  },
  // The texts of the app, see `scripts/lintTexts.js`. `eslint-suppressions.json` has the files that aren't done.
  {
    files: ['src/**/*.{ts,tsx}'],
    // The design file and the hooks of the tests have texts for developers only.
    ignores: ['src/**/*.test.ts', 'src/design/**', 'src/world/testHook.ts', 'src/world/testBoxes.ts', 'src/world/deskHook.ts'],
    plugins: { texts },
    rules: { 'texts/catalog-only': 'error', 'texts/formats-only': 'error' },
  },
  {
    files: ['src/texts/Formats.ts'],
    rules: { 'texts/formats-only': 'off' },
  },
])
