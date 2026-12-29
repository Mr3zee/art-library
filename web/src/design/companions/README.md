# Companion fonts

`companions.css` gives letters to fonts of the design that don't have them.

| Font of the design | Cyrillic | Greek |
|---|---|---|
| Special Elite | TT2020, style E | TT2020, style E |
| Josefin Sans | Raleway | Commissioner |
| Playfair Display | Its own | GFS Didot |
| Oswald | Its own | Roboto Condensed |
| Caveat | Its own | Mynerve |
| EB Garamond | Its own | Its own |

TT2020 has no npm package, so its files are in this folder. All other files come from the npm packages, without changes.

| File | Origin | License |
|---|---|---|
| `tt2020-style-e-*.woff2` | TT2020, style E, version 0.2, https://github.com/ctrlcctrlv/TT2020 | OFL-1.1 |

The files of TT2020 are changed, so the letters look like the ones of Special Elite:

- A file has only the letters of its script, and one form of each letter. TT2020 has nine forms of a letter. The first form of a few letters has a gap, so these letters have the second form.
- The strokes are thinner, and the letters are 10% larger.
- The wide letters, for example ж and щ, have more room, and the Greek ι has less.

The font has no reserved name, so a changed file can keep it.

To make the files again from `dist/TT2020StyleE-Regular.ttf`, install HarfBuzz and run `node make/companion.mjs TT2020StyleE-Regular.ttf`.

## The tables of the letters

`make/letterTables.mjs` writes two tables from the font files, because the browsers round the sizes of the letters in different ways:

| Table | Letters | It has |
|---|---|---|
| `src/world/films/bandLetters.json` | The bold ones on the cans and the cases | The widths, the distance of each pair, and how far the ink goes above and below the line |
| `src/world/books/bookLetters.json` | The ones on the books | The widths and the distance of each pair |

After an update of a font package, install HarfBuzz and run `node src/design/companions/make/letterTables.mjs` in `web/`. `letterTable.test.ts` fails until then.
