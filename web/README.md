# Web app

The shelf scene of Art Library. [Development](../README.md#web-app) has the first steps, and
[Architecture](../docs/architecture.md#designs) describes the design tokens.

## Gateway

`VITE_GATEWAY` selects the gateway when the dev server or the build starts:

| Value | Gateway | Default for |
|---|---|---|
| `demo` | Demo data in memory. The data is lost when the page closes. | `pnpm dev` |
| `http` | The gateway on the origin of the page | `pnpm build` |

To build the app with demo data, run `VITE_GATEWAY=demo pnpm build`.

With demo data, the parameter `books` of the address creates a large library with difficult books, for example
`http://localhost:5173/?books=2000`.

## Checks

| Command | Checks |
|---|---|
| `pnpm lint` | ESLint |
| `pnpm typecheck` | TypeScript |
| `pnpm test:scale` | Fails until stage B of WP5d, because it checks the old scene. The visuals and the frame times with 2,000 difficult books, in Chromium. Run `pnpm exec playwright install chromium` one time first, and stop `pnpm preview`. |
| `pnpm test` | The default design, the bounds of the tokens, the contrast of the spines, and that the code has no visual values outside of the tokens |

## Fonts

[Third-party notices](public/THIRD_PARTY_NOTICES.md) has the licenses of the fonts. When you add a font, add
it there and to `src/design/fonts.ts`.
