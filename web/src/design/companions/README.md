# Companion fonts

`companions.css` gives letters to two fonts of the design that don't have them.

| File | Origin | License |
|---|---|---|
| `tt2020-style-e-*.woff2` | TT2020, style E, version 0.2, https://github.com/ctrlcctrlv/TT2020 | OFL-1.1 |

The files are changed: they have only the letters of their group, one form of each letter, strokes that are 8 units thinner on each side, and a size of 110%.
So the letters have the weight and the height of Special Elite. The font has no reserved name, so a changed file can keep it.

To make a file again from `dist/TT2020StyleE-Regular.ttf`:

1. `hb-subset TT2020StyleE-Regular.ttf --unicodes=RANGE --layout-features-=calt --no-hinting --name-IDs='*' -o part.ttf`. The ranges are in `companions.css`.
2. `node make/companion.mjs part.ttf FILE.woff2 8 1.1`
