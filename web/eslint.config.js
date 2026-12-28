import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { texts } from './scripts/lintTexts.js'

const ACTIVITY = { name: 'react', importNames: ['Activity'], message: 'A hidden <Activity> closes the view models of its components.' }

/** The view models of the administration, see section 6 of `docs/admin-room.md`. */
const ADMIN_MODELS = {
  regex: '^art-library-client$',
  importNamePattern: '^(create)?(Js)?(BrassKey|KeyCabinet|NewReaders|PasswordLink|Readers|SignalBox)View',
  message: 'Only the files in src/world/keeper import the view models of the administration.',
}

/** The folder with the objects of the administration has one way in, and one file uses it. */
const KEEPER_FOLDER = { regex: '(^|/)keeper/', message: 'Only src/world/World.tsx imports the keeper\'s side, and only src/world/keeper/index.ts.' }

export default defineConfig([
  // A spike is a measurement, and no product file imports it.
  globalIgnores(['dist', '**/*.gen.ts']),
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
          paths: [ACTIVITY],
          patterns: [ADMIN_MODELS, KEEPER_FOLDER],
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
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', { selector: "ImportExpression[source.value=/(^|\\/)keeper\\//]", message: KEEPER_FOLDER.message }],
    },
  },
  // The two exceptions of the rules for the administration.
  {
    files: ['src/world/keeper/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { paths: [ACTIVITY] }] },
  },
  {
    files: ['src/world/World.tsx'],
    rules: { 'no-restricted-imports': ['error', { paths: [ACTIVITY], patterns: [ADMIN_MODELS, { ...KEEPER_FOLDER, regex: '(^|/)keeper/(?!index\\.ts$)' }] }] },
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
