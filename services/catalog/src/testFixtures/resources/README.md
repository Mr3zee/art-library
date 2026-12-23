# Test data

| Path | Origin |
|---|---|
| `openlibrary/*.json` | Real answers of `openlibrary.org`, recorded on 2026-12-22 |
| `openlibrary/batch-details.json`, `openlibrary/works-search.json` | Real answers of `openlibrary.org` to requests for several books, recorded on 2026-12-23 |
| `googlebooks/quota-exceeded.json` | The real answer of Google Books to a request without an API key, recorded on 2026-12-22 |
| `googlebooks/volume-zyTCAlFPjgYC.json` | The example in the [documentation](https://developers.google.com/books/docs/v1/using) of Google Books, without the lines that have only `...` |
| `googlebooks/search-*.json` | Made by hand from the example. Replace them with recorded answers when an API key is available. |
| `images/*.webp` | Generated with `cwebp`: the left half is red, the right half is blue. `red-blue-rotated.webp` has the EXIF orientation 6 and a GPS position. |
