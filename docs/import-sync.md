# Import and sync from other book services

Status: design with the product decisions P-056 and P-067 to P-077. The import needs the model of
[Library model 2](library-model-2.md) first.

The IDs in parentheses point to the [decision log](DECISIONS.md). All facts about other services were checked on
2026-12-23. The [last section](#sources) has the sources and the limits of the check.

## Overview

- A user brings books, reads, ratings, and reviews from another service into Art Library.
- There are two levels: an **import** of a file that the user exported, and a **connection** that the instance checks
  on a schedule. Both use the same steps after the first one.
- Imported books arrive on a porter's trolley that comes from the left of the room (P-072). A book moves to a shelf or to the cart only
  when the user moves it (P-037).
- A later change at the service becomes a slip in the book. The user accepts or declines it. A sync never overwrites a
  value that the user changed here (P-073).
- An instance uses nothing central (P-056). The owner of an instance registers an own app at Hardcover (P-074).
- A new service, `sync`, holds the connections, the crate, and the journal.
- The Goodreads export file comes first, then the continuous sync with Hardcover (P-068).

Main facts behind the design:

- **Goodreads has no sanctioned way for a continuous sync.** The API gives no new keys since December 2020, and
  Goodreads [shut down all RSS feeds in October 2026][gr-rss]. The export file is the only way.
- StoryGraph has no public API. The export file is the only way.
- Hardcover is the only large service with a documented API, OAuth, and permission to read the own data.

## What each service offers

### Overview of the services

"Sanctioned" means that the service documents the way for its users or developers.

| Service | Possible | Sanctioned way | Direction | Effort | Risk |
|---|---|---|---|---|---|
| Goodreads | Import | Export file (CSV) | In | Small | Medium: the owner removed the API and the feeds, and can remove the export |
| StoryGraph | Import | Export file (CSV) | In | Small, after Goodreads | Low. A public API is announced without a date. |
| LibraryThing | Import | Export file (TSV, JSON, Excel, MARC) | In | Small, after Goodreads | Low. The encoding of the file differs. |
| Open Library | Import and sync | Public JSON of a public reading log, export file (CSV) | In | Small | Low. No read dates in either format. |
| Hardcover | Import and sync | GraphQL API with OAuth, export file (CSV) | In. Two-way is sanctioned, see below. | Large for the first connection | Medium: the API is in beta |
| BookWyrm | Import. Sync only in part. | Export file (CSV), RSS and ActivityPub for public shelves | In | Small for the file, medium for a feed | Low. A user-supplied host. |
| NeoDB | Import and sync | REST API with OAuth, webhooks | In. Two-way is sanctioned, see below. | Medium | Low. A user-supplied host. |
| Literal | Import. Sync is possible. | GraphQL API, export file (CSV) | In | Medium | Medium: its documentation wasn't readable in this check |
| Bookly, Bookshelf | Import | Export file (CSV) | In | Small each | Medium: no published format |
| Bookmory | Not confirmed | A backup exists. Its format isn't documented. | | | |
| Kindle | Import of the reading history | Data request (zip of CSV files), `My Clippings.txt` for highlights | In | Medium | High: no documented format, no ISBN |
| Audible | Not in practice | Data request only | In | Medium | High |
| Apple Books | Purchases only | Data request | In | Medium | High: no reading data |
| Google Play Books | Import and sync of the shelves | Books API with OAuth | In | Medium | Medium: each instance needs a Google project. No own ratings, no read dates. |
| Kobo | No | None for other apps. Kobo sends the progress to StoryGraph. | | | |
| Libby | Import of the loans | Timeline export (table, spreadsheet, data) | In | Small | Low. A loan isn't a read. |
| Calibre | Import and sync | CSV catalog, `calibredb`, content server on the user's network | In | Medium | Low. Read status and dates are custom columns. |
| calibre-web | Import of the books | OPDS feed on the user's network | In | Medium | Low. OPDS has no ratings and no read dates. |
| Zotero | Not relevant | API with keys | | | A tool for citations, not for reading logs |

Two-way sync stays out of scope. Hardcover and NeoDB document an API that writes, so a later "out" direction is
possible for them only.

### What is not possible

| Wish | Reason |
|---|---|
| Continuous sync with Goodreads | No API keys, no feeds. The remaining tools read the web pages or a widget, or use the session cookie of the user. |
| Continuous sync with StoryGraph | No API. Unofficial wrappers read the web pages. |
| Continuous sync with Kindle, Audible, Apple Books, Kobo | No public API for reading data. Tools for Audible use the private API of the app, tools for Kindle highlights read the web page of the user. |
| Continuous sync with LibraryThing | LibraryThing has no API for the books of a member, and its terms forbid bots. |
| All re-reads from Goodreads | The export has one date and a number of reads. |

Art Library doesn't read web pages of a service, doesn't use session cookies, and doesn't use private APIs. A source
that has only these ways isn't a source.

A user can repeat a file import at any time. The instance compares the new file with the last one, so a repeated import
works as a manual sync for Goodreads and StoryGraph.

### Goodreads

| Topic | Fact |
|---|---|
| API | ["No longer issues new developer keys … and plans to retire the current version of these tools"][gr-api] |
| Feeds | ["As of October 2026, RSS feeds have been discontinued."][gr-rss] The notice is from 2026-11-05 and names the export as the replacement. |
| Export | [My Books → Import and export → Export Library][gr-export], only on the desktop site. A large library takes a few minutes. |
| Full data request | [A request for all data][gr-full]. The download link works for 90 days. Users report a zip with JSON files. |
| Terms | The license excludes ["any use of data mining, robots, or similar data gathering and extraction tools"][gr-terms] (revision of 2021-04-28). `robots.txt` also disallows `/review/list`. |
| Fields | Book ID, title, authors, ISBN, ISBN-13, own rating, publisher, binding, pages, years, date read, date added, shelves with positions, exclusive shelf, review, spoiler, private notes, read count, owned copies |
| Rating | 0 to 5. The site has whole stars, but a file can have a decimal number, for example `4.5`. 0 means no rating. |
| Missing | Covers, start dates, progress, dates of earlier reads |

Details of the file:

- The ISBN columns have the form `="9781250313195"`, a spreadsheet formula that protects leading zeros. An e-book often
  has an empty one.
- A date has the form `2020/10/25`.
- A review has HTML, for example `<b>` and `<br/>`.
- The header changes between years: some files have no columns for the purchase and the condition. The parser reads the
  columns by name.

### StoryGraph

| Topic | Fact |
|---|---|
| API | None. The [request][sg-api] has the status "Long-term". The team wrote on 2026-05-21: ["We do still hope to offer one as soon as possible though."][sg-kobo] |
| Export | [Manage Account → Export StoryGraph Library → Generate export][ryot-sg]. An e-mail reports that the file is ready. |
| Terms | The terms permit a copy for ["personal, non-commercial transitory viewing only"][sg-terms]. They don't name automated access or the export. |
| Fields | Title, authors, contributors, ISBN or an ID of StoryGraph, format, read status, date added, last date read, dates read, read count, star rating, review, tags, owned, moods, and pace |
| Rating | 0.25 to 5 in quarter stars |
| Statuses | `to-read`, `currently-reading`, `read`, `did-not-finish`. The parser accepts other values and shows them as "unknown". |
| Missing | Covers, progress, journal, a stable row ID |

The public samples show only one date in "Dates Read". The form for several dates needs a real file before the parser
accepts it.

### LibraryThing

| Topic | Fact |
|---|---|
| API | [The developer page][lt-dev] has no API for the books of a member and names the export page for the own data. The [JSON Books API][lt-json] is for widgets in a browser, not for exports. |
| Export | [Excel, tab-delimited text, JSON][lt-export], and MARC |
| Terms | [Automated access is forbidden][lt-terms] "Except through an interface we expressly authorize" or with written permission |
| Fields | Book ID, work ID, title, authors, date, review, rating, private comment, dates acquired, started, and read, tags, collections, languages, ISBNs, size, weight, pages |
| Rating | Half stars, 0.5 to 5 |
| Details | Dates and ISBNs are in brackets: `[2007-05-08]`. BookWyrm reads the file as ISO-8859-1. |

The file has the physical size of the book. The first version ignores it, because the catalog owns the metadata.

### Open Library

| Topic | Fact |
|---|---|
| API | [`/people/{user}/books/want-to-read.json`][ol-mybooks], `currently-reading.json`, `already-read.json`, and the [lists][ol-api]. No key. The reading log must be public. |
| Limits | [1 request per second, or 3 with a contact][ol-api] in the `User-Agent` |
| Terms | ["Don't make hundreds of single-book requests."][ol-api] Use batch requests or the monthly dumps. |
| Fields | Work, logged edition when the user selected one, date of the log entry |
| Missing | Ratings, reviews, and read dates in this API. The date of the log entry isn't a read date. |

The CSV export has only the work ID, the edition ID, and the bookshelf in the public sample.

### Hardcover

| Topic | Fact |
|---|---|
| API | [GraphQL][hc-start], the same API as the website uses. Status: beta, "could break in the future". |
| Sign-in | [OAuth 2.1 with PKCE, or the device flow][hc-oauth]. An access token lasts 1 week. A refresh token lasts 6 months and works one time. |
| Personal keys | They exist, but: ["Never ask a user to paste a PAT into your app."][hc-start] |
| Limits | [60 requests per minute, bursts of 10, 5,000 per day][hc-start] for a free account, shared by all apps of the user. A query has 30 seconds. |
| Terms | ["You own your data."][hc-start] An app can't read the data of another user, and a public website or commercial product can't use user data without the user. |
| Fields | [Status, rating, review, private notes, owned, privacy, edition, each read with its dates][hc-userbooks], lists, journal, `updated_at` |
| Rating | 0.5 to 5 in half stars |
| Statuses | Want to read, reading, read, paused, did not finish, ignored |
| Deletions | [The API doesn't report them][hc-sync]. A client compares the list of IDs. |
| Export | CSV at `hardcover.app/account/exports`, [since 2025-08-27][hc-export] |

The roadmap of the API announces a maximum query depth of 3. The connector must use flat queries from the start.

### BookWyrm and NeoDB

Both are servers that many people run, so the user gives the address of the server.

| | BookWyrm | NeoDB |
|---|---|---|
| Project | Version 0.10.2, [on Codeberg][bw-code] since 2026 | [Active on GitHub][neodb], AGPL-3.0 |
| Own data | CSV export: identifiers, ISBNs, shelf, rating, review, and dates of the latest read | [REST API with OAuth][neodb-api]: shelf type, rating, comment, tags, progress |
| Feeds | [RSS for each public or unlisted shelf][bw-rss], only the newest 10 books, without ratings and read dates. [ActivityPub collections][bw-ap] for shelves. | ActivityPub |
| Webhooks | No | Yes. One try for each change, no signature. |
| Rating | 0 to 5 | 1 to 10, the same as here |
| Art forms | Books | Books, movies, series, music, games, podcasts |

- The BookWyrm feed can't be the only source: 11 new books between two checks lose one book.
- NeoDB is the best test for other art forms later, because one API has all of them.
- The license of BookWyrm (Anti-Capitalist Software License 1.4) isn't compatible with this project. Don't copy its
  code or its test files.

### Reading platforms

| Platform | What the user can get | What is missing |
|---|---|---|
| Kindle | [A data request][amazon-data] gives a zip with reading sessions. A guide names `Kindle.ReadingInsights` and `Kindle.Annotations`. | A documented format, ISBNs. The books have an ASIN. |
| Audible | A data request | An official export of the listening history |
| Apple Books | [Purchases and downloads][apple-data] | Finished books, dates. Open-source tools read the local database of the Mac app. |
| Google Play Books | [Shelves through the Books API][gbooks]: to read, reading now, have read, reviewed, purchased, own shelves | Own ratings, read dates. The [Data Portability API][google-portability] doesn't name books. |
| Kobo | Nothing for other apps. [Kobo sends "currently reading" and the progress to StoryGraph][kobo-sg]. | An API, an export |
| Libby | [Timeline export][libby], with the filters of the user | Read dates. A returned loan isn't a finished book. |

The [terms of Amazon][amazon-terms] have the same clause against robots as Goodreads, which is a company of Amazon.

### Local libraries

| Tool | Way | Note |
|---|---|---|
| Calibre | [`calibredb list --for-machine`][calibredb] gives JSON, also from a content server. `calibredb catalog` gives CSV. | Rating, identifiers, ISBN. Calibre has no built-in read status, so users add custom columns. |
| calibre-web | OPDS | It has only the books, their covers, and the files |
| Audiobookshelf, Kavita, BookLore, KOReader | Own APIs on the user's server | Later sources with progress and finish dates. Not checked in detail. |

### Generic formats

| Format | Use |
|---|---|
| Goodreads CSV | The de facto exchange format. StoryGraph and many others import it, and tools write it. A file from another app with these columns works with the Goodreads parser. |
| StoryGraph CSV | The second format that other tools read |
| [OPDS][opds] | A catalog of files. It has a shelf of the user, but no status, rating, or read date. |
| RIS, BibTeX | Citations. No status, rating, or read date. Not a source. |

### What other open-source tools do

| Tool | License | Way |
|---|---|---|
| [Ryot](https://github.com/ignisda/ryot) | GPL-3.0 | Imports files of Goodreads, StoryGraph, and Hardcover. StoryGraph books need an ISBN. |
| [Yamtrack](https://github.com/FuzzyGrim/Yamtrack) | AGPL-3.0 | Imports the Goodreads file |
| [NeoDB](https://github.com/neodb-social/neodb) | AGPL-3.0 | Imports files of Goodreads, StoryGraph, and Hardcover. The user reviews the matches in a table before the import. |
| [BookWyrm](https://codeberg.org/bookwyrm-social/bookwyrm) | ACSL 1.4 | Imports files of Goodreads, StoryGraph, LibraryThing, Open Library, Calibre, and OpenReads |
| [audiobookshelf-hardcover-sync](https://github.com/drallgood/audiobookshelf-hardcover-sync) | Apache-2.0 | Writes the progress to the Hardcover API |
| [hardcoverapp.koplugin](https://github.com/Billiam/hardcoverapp.koplugin) | MIT | Writes the progress to the Hardcover API |
| [Booksidian](https://github.com/michabrugger/booksidian_plugin) | MIT | Read the RSS feeds of Goodreads, which no longer exist |
| [storygraph-api](https://github.com/ym496/storygraph-api) | MIT | Reads the web pages of StoryGraph |
| [Audible](https://github.com/mkb79/Audible) | AGPL-3.0 | Uses the private API of the Audible app |
| [obsidian-kindle-plugin](https://github.com/hadynz/obsidian-kindle-plugin) | MIT | Reads highlights from the Kindle web page or from `My Clippings.txt` |

After October 2026, several Goodreads tools moved to the public shelf widget or to the session cookie of the user. The
terms of Goodreads don't permit this, so this design doesn't use it.

## Model

### Terms

| Term | Meaning |
|---|---|
| Source | One service for one account: a series of files, or one connection |
| Entry | One book at the source, with all its facts |
| Delivery | The result of one run: new entries and changed entries |
| Porter's trolley | The entries of one source that the user didn't shelve yet come on it, load by load. It is [the trolley of a list of ISBNs](delivery-trolley.md). In this document, "crate" without another word is this trolley. |
| Slip | One proposed change to a book that is already in the room |

### Steps of a run

```mermaid
flowchart LR
  F["File from the user"] --> P["Parse into entries"]
  A["API of the service"] --> P
  P --> D["Compare with the last known state"]
  D -->|"New entry"| M["Find the edition in the catalog"]
  M --> C["Crate"]
  C -->|"The user moves the book"| L["Shelf or cart"]
  D -->|"Changed entry of a shelved book"| S["Slip in the book"]
  S -->|"The user accepts"| L
  D -->|"No change"| N["Nothing"]
```

### States of an entry

| State | Meaning | Next state |
|---|---|---|
| Matching | The catalog looks for the edition | In the crate |
| In the crate | The book waits for the user | Placed, or left out |
| Placed | The book is in the library or on the cart | Removed here |
| Left out | The user doesn't want the book | In the crate, when the user takes it back |
| Removed here | The user removed the book from the room after the import | In the crate, when the user takes it back |

"No longer at the source" is a mark on an entry, not a state.

## Matching

### Order

The first step with a result wins:

1. The source knows the entry already: use the edition from the last run.
2. ISBN-13, or ISBN-10 changed to ISBN-13. An invalid ISBN counts as missing.
3. An Open Library edition ID or work ID, which files of Open Library and BookWyrm have.
4. The book ID of Goodreads or LibraryThing, through the identifiers in Open Library.
5. Title and author, with the title search of the catalog.
6. No match: a draft of a manual edition.

Step 4 can have few results: Open Library didn't know the Goodreads ID of the first book in the sample file. The value of this
step has to be measured with real files before someone builds it.

### Confidence

| Level | Rule | What the user sees in the crate |
|---|---|---|
| Sure | Steps 1 to 3 with an edition | The book with its cover |
| Likely | Step 3 with only a work, step 4, or step 5 with an equal title and an equal author | The book with a paper strip: "Is this your edition?" The strip has the text of the source. |
| Unsure | Step 5 with a similar title and an equal last name | A book in plain paper with up to three index cards of candidates |
| None | No candidate | A book in plain paper with the title and the author of the source |

- Before the comparison, the matcher removes the series in parentheses, the subtitle, articles, accents, and
  punctuation. The year, the publisher, the page count, and the language select one of several editions.
- The limits for "similar" come from tests with sample files.
- The user can change the edition of each book. The answer stays for later runs.
- A bulk action takes "sure" and "likely" books. "Unsure" books and books without a candidate stay in the crate until the
  user answers for each book (P-077, P-088).

### Editions and works

- An item is one edition, and an account has one item for each edition. An entry with the same edition as an existing
  item becomes linked to the item and doesn't enter the crate.
- When the user has another edition of the same work, the book in the crate has a strip: "You have this book in another
  edition." The user links the two or takes both. The import never merges them.
- When the source gives only a work, the catalog prefers an edition with a cover, in the language of the title.

### Books without a match

- The crate shows the text of the source. The `sync` service stores the draft.
- The catalog gets a manual edition only when the user shelves the book, because the catalog never deletes an edition.
- The manual edition belongs to the user, who can edit it and add a cover (P-022).

### Requests to Open Library

`LookupByIsbn` sends at least one request for each book. Open Library asks clients not to do this for hundreds of books.
The catalog gets a batch lookup:

- One request with many ISBNs to `/api/books?bibkeys=ISBN:…,ISBN:…&jscmd=details`. A test with three editions of one work
  returned the exact edition for each ISBN, and `details` has the work.
- `search.json` with several ISBNs isn't enough. It groups the results by work, and in the same test one ISBN got another
  edition of the work.
- Open Library calls `/api/books` a legacy API. When it disappears, the monthly dump is the other way for large imports.
- A batch has at most 50 ISBNs. A library of 2,000 books needs 40 requests.
- Imports have a background queue. A lookup of a user goes first, because one lookup uses Open Library at a time (T-070).
- The catalog downloads the covers after the match, one every 2 seconds, and first the books that the user shelves. Open
  Library [asks clients not to crawl the covers][ol-covers]. Until then, a book has its generated look (T-016).
- With Google Books, the catalog asks it only for ISBNs without a result.

The time for 2,000 books: about 1 minute for the matches, about 1 hour for the covers. The title search needs one request
for each book, so 200 books without an ISBN take about 4 minutes.

An import stores the matched editions in the catalog before the user shelves the books. This is an exception to T-038: the
user selected the edition at the source.

Covers come only from the catalog. The `sync` service never loads a cover from the address of a source.

## Mapping

### Shelves and statuses

| Goodreads | StoryGraph | Hardcover | Suggested place | Status after shelving |
|---|---|---|---|---|
| `to-read`, not owned | `to-read`, not owned | Want to read, not owned | Cart (P-071) | None |
| `to-read`, owned | `to-read`, owned | Want to read, owned | Shelf (P-071) | Unread |
| `currently-reading` | `currently-reading` | Reading | Shelf | Reading |
| `read` | `read` | Read | Shelf | Read |
| Exclusive shelf with a name such as `did-not-finish`, `dnf`, `abandoned` | `did-not-finish` | Did not finish | Shelf | Dropped |
| Exclusive shelf with a name such as `paused`, `on-hold` | Unknown value | Paused | Shelf | Postponed |
| Another exclusive shelf | | | Shelf | The user selects one status for the whole group |
| | | Ignored | Not imported | |

- A source for LibraryThing has no status: a read date means read, a start date alone means reading, and no date means
  unread. The collection "Wishlist" goes to the cart, and "Your library" to a shelf.
- The other shelves, lists, and collections of a source become dividers in the crate. A book can be on many shelves at
  the source but stands on one shelf here. The crate shows it behind the first divider in the order of the source, and
  its paper label names the others.
- Tags, moods, pace, and genres aren't imported, because the product has no tags.
- The format comes from the binding: paper, e-book, or audiobook. An unknown binding means no format.
- Progress isn't imported. A book with progress has the status reading.

### Ratings

A rating here is a number from 1 to 10 in steps of 0.25 (P-067). The import doubles the stars. A value between two steps
goes up to the next step (P-070).

| Stars at the source | Rating here |
|---|---|
| None, or 0 | No rating |
| 0.25 | 1, the lowest rating |
| 0.5 | 1 |
| 1 | 2 |
| 3.3 | 6.75. The double is 6.6, and the next step is 6.75. |
| 3.5 | 7 |
| 3.75 | 7.5 |
| 4 | 8 |
| 4.25 | 8.5 |
| 4.75 | 9.5 |
| 5 | 10 |

- Whole stars of Goodreads, and the stars of Hardcover and LibraryThing (half), and StoryGraph (quarter) convert without a loss. One
  exception: 0.25 stars are 0.5, which is below the lowest rating, so they become 1.
- Only a source with finer steps needs the rule for values between two steps.
- The rating of NeoDB has the scale 1 to 10 already, so the import doesn't double it.
- The formula for the stored number of quarters is `max(4, ceil(stars × 8))`. The parser computes it from the decimal text,
  not from a binary fraction. Otherwise a value on a step can go up by one step.
- A value outside the scale of the source counts as no rating, and the packing slip shows it.
- The packing slip shows the rule before the user shelves the first book.
- The entry keeps the original value. A later sync compares the original values, so the conversion never makes a slip.

### Reads and dates

| Fact at the source | Here |
|---|---|
| Finish date with a day | A read with this day |
| Finish date with a month or a year | A read with the same precision (P-024) |
| Read, without a date | A read without a date (P-069) |
| Several reads with dates | One read for each. The rating and the review go to the latest one. |
| Read count higher than the number of dates | One read for each date. The packing slip shows the number. The import invents no reads. |
| Start date | Not imported. A read has only the finish date. |
| Date added | Not imported. It is never a read date. |

A read without a date is common: both sample files of StoryGraph and Goodreads have books without one.
[Library model 2](library-model-2.md#reads-without-a-date) has the order of these reads.

It isn't confirmed how Goodreads writes a date with only a year. If the file has `2015/01/01`, the import can't see the
difference. Then the packing slip marks all dates on January 1, and one action changes them to years.

### Reviews and private data

| Field | Rule |
|---|---|
| Review | Text without HTML. Paragraphs and line breaks stay. Links become their text and address. |
| Review or private notes above 10,000 characters | Not cut. The book has a strip with the reason, and the user shortens the text. |
| Spoiler flag | The first line of the review becomes "Spoilers". |
| Private notes, private comment | Text without HTML, in the private notes of the book (P-075). Friends never see them. |
| Book with the privacy "private" or "followers" | Arrives hidden from friends (P-075) |
| Recommended by, purchase price, condition, lending | Not imported and not stored |

A service has one rating and one review for a book. Their place depends on the book:

| Book at the source | Place of the rating and the review |
|---|---|
| It has at least one finished read | The latest read, also when the book is dropped now |
| It has no finished read, and it goes to a shelf, for example a dropped book | The opinion of the book (P-076) |
| It has no finished read, and it goes to the cart | They stay in the entry, and the packing slip shows them. A wishlist book has no rating. When the user puts the book from the crate on a shelf, they become the opinion. |

- The private notes and the review are two fields in each layer. A private note must never become a part of a review,
  because friends see the reviews (P-043).
- The call that creates the book also sets "hidden". A second call would leave a moment in which friends see the book.

## In the room

### Objects

| Function | Object | Action |
|---|---|---|
| Start an import, connect a service, see the history | Delivery book on the desk, with one page for each source | Put a file on an empty page, or write a connection card. The page lists the deliveries. |
| New books | Porter's trolley at the door, with a delivery label: the name of the service and the date | Pull a book out and put it on a shelf or on the cart |
| Shelves of the source | Card dividers in the crate, with the names of the shelves | Pull a divider to the bookcase. Its books become a new named shelf. |
| Summary and rules | Packing slip in the slot of the trolley | Read the numbers and the rules for ratings and statuses. Change a group. Press a stamp for a bulk action. |
| Question about a book | Paper strip around the book | Answer it, or select an index card |
| Change at the source | Slip in the pocket of the book, at the right side | Stamp "Accept" or "Decline" |
| A book that the user doesn't want | Packing slip | Strike the book out. It stays on the packing slip under "Left out". |

The room has two crates, and the user must not confuse them (P-063, P-072):

| | Porter's trolley | "Give away" crate |
|---|---|---|
| Meaning | Books come in | Books go out |
| Place | At the door, on the side away from the letters | Between the bookcase and the cart |
| Visible | Only while a delivery has books | Always |
| Look | Transport box of light, rough wood, with rope handles, stenciled marks, and a lid | Small wooden crate, as in the scene today |
| Text | White printed delivery label with a frame, on the front | Paper tag: "Give away" |
| Drag | The user pulls books out | The user puts books in |

- The porter's trolley takes no book of the room. The "Give away" crate takes no book of a delivery: the packing slip is the place for
  it.
- The label uses the name of the service as text, without its logo.
- The letters of the friends lie under the mail slot (P-048). The crate never covers them.
- The crate comes in through the door with an animation when the first books are ready (P-038). It leaves the same way when
  it is empty.
- There is one crate for each source. Two crates stand next to each other.
- The top layer shows at most 40 books, so a crate with 2,000 books costs little to draw (P-030). The dividers and the
  mouse wheel move through the crate.
- A new delivery has no number, no sound, and no e-mail, as a friend request (P-048).
- The keyboard and screen readers use the DOM mirror (T-075): the crate is a list, and each book has the action "Put on
  shelf".

### Shelving

| Way | Result |
|---|---|
| One book | The place where the user puts it |
| One divider | One new named shelf at the end of the bookcase, or the end of an existing shelf when the user drops it there |
| Stamp "One shelf" | All books for shelves on one new shelf with the name of the service |
| Stamp "By shelf" | One new named shelf for each divider. Books of "want to read" go to the cart. |

- Each bulk action shows a list of its results first: the names of the new shelves and the number of books.
- The books of a new shelf have the order of the source, or author order when the source has none.
- No action changes the order of an existing shelf. Books only join at the end.
- A shelf name above 60 characters is cut on the packing slip, where the user can edit it.
- After a bulk action, "Undo" returns to the crate all books that the user didn't change since.
- Nothing happens when the user ignores the crate. The books in it aren't in the library, the search, or the numbers.

### Repeated runs

- A new book goes into the crate of its source.
- A changed book that is still in the crate gets the new facts at once. The user owns no values of it yet, except for the
  answers about the edition and the status, which stay.
- A changed book in the room gets a slip.

### Slips

The `sync` service compares three values for each field: the last value that this source gave (`base`), the new value of
the source (`new`), and the value in the library (`here`).

| Case | Result |
|---|---|
| `new` equals `base` | Nothing |
| `new` equals `here` | Nothing. `base` becomes `new`. |
| `here` equals `base` | A slip: "Goodreads has a new rating: 8" |
| All three differ | A slip that shows both values: "You have 7, Goodreads has 8" |

- A slip is for one field: status, format, opinion, private notes, "hidden from friends", or one read with its date, rating,
  and review.
- "Accept" writes the value. "Decline" stores `new` as `base`, so the same slip doesn't come again.
- A newer change replaces an open slip of the same field.
- Each connection has a switch "Accept without a question" (P-073). It is off at the start. It works only for the case
  "`here` equals `base`". A conflict always makes a slip.
- A change from private to public at the source always makes a slip, also with the switch on. A sync never shows a hidden
  book to friends without the user.
- A slip never moves a book. When the source changes "want to read" to "read", the book on the cart gets a strip: "Read
  on Hardcover. Put it on a shelf." When the user moves it, the status and the read come with it.
- The packing slip has a stamp "Accept all slips" with the list of changes.

## Identity and conflicts

### IDs of the entries

| Source | ID of the entry | ID of a read |
|---|---|---|
| Goodreads | `Book Id` | The finish date. A single read keeps its identity when the date changes. |
| StoryGraph | The value of `ISBN/UID`. Without it, a hash of the title and the authors. | The finish date |
| LibraryThing | `Book Id` | The finish date |
| Open Library | The work ID | None |
| Hardcover | `user_books.id` | `user_book_reads.id` |
| BookWyrm | `remote_id` | The finish date |
| NeoDB | The ID of the item | None |

- When the user changes the edition at Goodreads or StoryGraph, the ID changes. A new entry with the same work as a
  missing entry of the same source is a candidate for the same book. The user sees a slip and no second book.
- All writes use the pair of source and entry ID as a unique key.

### The same run two times

- The hash of an uploaded file is stored. The same file again changes nothing, and the delivery book shows that.
- One source has one run at a time.
- A run stores each page of results and the cursor in one transaction. After a crash, the run continues with the cursor.
- To shelve a book, the `sync` service sends the ID of the entry to `library`. A second call with the same ID returns the
  item of the first call.

### Special cases

| Case | Rule |
|---|---|
| The source deleted the book | The book here stays. The packing slip marks it "No longer on Hardcover". A book in the crate gets the same mark. |
| A book isn't in a new file | Nothing. A user can export a part of the library. |
| The user removed the book here | The entry becomes "removed here" at the next run. Later runs don't bring the book back. The packing slip lists it, and the user can take it back. |
| The user deleted a read or a review here | The deletion is the value of `here`. The import doesn't restore it. |
| Two sources know the same book | Both entries link to one item. The first one creates it. The second one makes slips only for different values, with its name on the slip. |
| Two sources have the same read | Reads with the same finish date are one read. A year or a month matches a day inside it, and the more precise date wins. |
| Two sources have the same book, and one of them has a read without a date | It is the same read as the latest read of the other source, so the import adds no second read. |
| Two sources disagree permanently | Each source has its own `base`, so each one asks one time for each change. |
| The user disconnects a source | The books in the room stay. The user selects if the crate stays or leaves. |

### Journal

- Each run has a row: source, start, end, result, and the numbers of new, changed, equal, skipped, and failed entries.
- Each slip has the old value, the new value, the answer, and the time.
- The delivery book shows the runs. The rows live for one year.
- The skipped rows of a file have the row number and the reason.

## Architecture

### Who owns what

| Service | Owns |
|---|---|
| `sync` (new) | Sources, tokens, schedules, connectors, parsers, entries, crate, slips, journal |
| `library` | Items, reads, statuses, shelves, as today. It never knows which service a book came from. |
| `catalog` | Editions, matching by ISBN and by title, covers, the limits for Open Library |
| `gateway` | The routes for the browser |

Reasons for a separate service:

- T-006 splits the services by data ownership. The entries and the tokens are user data, but they aren't the library.
- It is the only service with tokens for other companies. The other services never have them in memory or in their
  database.
- Its work is slow, runs in the background, and fails often. The library must not wait for it.
- Movies, games, and music need the same sources, journal, and crate later.
- An instance without `sync` works. The gateway doesn't count it for its readiness, and the delivery book shows that the
  function isn't available. Two things wait for it: the deletion of an account doesn't complete, and an export of a reader
  with a room of books fails, because it would miss the imports.

A module in `library` has fewer parts, but it gives the library network access and tokens, and a later split needs a move
between databases. A module in `catalog` mixes private data with data that all accounts share.

The all-in-one launcher starts the service too, so a self-hoster still runs one container (T-007).

```mermaid
flowchart LR
  B["Browser"] --> G["gateway"]
  G -->|"gRPC"| S["sync"]
  G --> L["library"]
  G --> C["catalog"]
  S -->|"Place and update items"| L
  S -->|"Batch lookup, manual editions"| C
  S -->|"HTTPS, fixed hosts"| H["Hardcover"]
  C -->|"HTTPS"| O["Open Library, Google Books"]
  S --> SD[("sync database")]
```

### Calls

| Service | New call | Rule |
|---|---|---|
| `library` | `PlaceImported` | At most 500 items in one transaction: optional new shelves, then items with status, format, reads, opinion, private notes, and "hidden from friends". Each item has an import ID, which is unique for the account. Returns one `LibraryChange`. |
| `library` | `ApplyImported` | Changes a field or a read only when the current value equals the expected value. Otherwise `FAILED_PRECONDITION`. |
| `library` | `GetImportState` | The current values and the existence of items by ID, for the comparison |
| `library` | `UndoImported` | Removes the listed items only when they are unchanged since `PlaceImported` |
| `catalog` | `StartIsbnBatch`, `GetIsbnBatch` | Exist already: a job for at most 500 ISBNs. See [Batches of ISBNs](architecture.md#batches-of-isbns). |
| `catalog` | `SearchEditions` with a background flag | Waits behind the lookups of users |

- `sync` calls `library` and `catalog` for each action of the user, and then stores the new state. When the last step
  fails, the import ID prevents a second item, and the next load of the crate repairs the state.
- The answer has the `LibraryChange`, so the client updates its store as for all other changes (T-042).
- A bulk action with more than 500 books is a series of calls. When one fails, its books stay in the crate.
- A change in the background increases the revision. An open client reloads at its next change (T-042).

### Data

[Architecture](architecture.md) has the tables that exist: `source`, `run`, `entry`, `entry_read`, `entry_shelf`, and three more for the details of a run and
of an entry. The complete `sync` database:

| Table | Holds |
|---|---|
| `source` | Account, kind, name, user name at the service, state, settings, next run, cursor, failures |
| `credential` | Source, encrypted tokens, ID of the encryption key, expiry |
| `run` | Source, kind, hash of the file, times, result, numbers |
| `entry` | Source, ID at the source, facts with the private notes, state, edition, confidence, item, marks |
| `entry_read` | Entry, ID of the read, date, rating, review, ID of the read in the library |
| `entry_shelf` | Entry, name of the shelf, position |
| `slip` | Entry, field, `base`, `new`, answer, times |

The tables have no column for the art form. It comes with the second art form, as in `library`. A connector returns a
common header (ID, title, people, dates, rating, lists) and a part for the art form.

### Routes

All routes need a session:

| Method and path | Use |
|---|---|
| `GET /sources` | The pages of the delivery book |
| `POST /sources/files` | Upload a file. The answer has the format, the numbers, and the source. |
| `POST /sources/connections` | Start a connection. The answer has the code and the address of the device flow. |
| `PUT /sources/{id}/settings`, `POST /sources/{id}/check`, `DELETE /sources/{id}` | Change, check now, disconnect |
| `GET /sources/{id}/crate` | The entries in the crate, in pages |
| `PUT /sources/{id}/entries/{entryId}` | Select an edition, a status, or "left out" |
| `POST /sources/{id}/placements`, `POST /sources/{id}/placements/undo` | Shelve books, undo |
| `GET /slips`, `POST /slips/answers` | Open slips, answers |

### Connecting to Hardcover

- The device flow fits a self-hosted instance: it needs no public address, no redirect, and no client secret.
- The connection card shows a code. The user enters it at `hardcover.app/link` and approves the access.
- The scopes are `read:library`, `read:lists`, `read:me:content`, and the scope for the catalog data that the queries
  need. The app requests no scope that permits a change.
- The owner of the instance registers an own app at Hardcover (P-074). The project has no app and ships no client ID
  (P-056).
- Without a client ID, the delivery book has no connection card for Hardcover. The page shows the administrator the setup
  steps, and it shows other users that the administrator can turn the connection on.
- All accounts of an instance use the app of the instance. Each user approves the access for the own Hardcover account.
- A client ID isn't a secret: a stranger can start the device flow in the name of the app. The card shows the user to
  approve only a code from the own room.
- A refresh token works one time. The service stores the new pair before it uses the new access token. When an answer gets
  lost, Hardcover ends the connection, and the user connects again.

Setup by the owner of the instance:

1. Sign in at Hardcover with an own account.
2. Register an app for the API at Hardcover:
   - Name: a name that the users of the instance know.
   - Sign-in: the device flow, without a client secret.
   - Scopes: only the scopes for reading from the list above.
3. Create the key for the tokens: 32 random bytes in a file. Set `SYNC_SECRET_KEY_FILE` to its path. Keep a copy of the
   file apart from the copy of the database.
4. Set `SYNC_HARDCOVER_CLIENT_ID` to the client ID of the app.
5. Restart the instance.
6. Open the delivery book. The page for Hardcover has an empty connection card.

When the owner replaces the app, the tokens of the old app stop, and each user connects again. The books and the crate
stay.

The registration in step 2 isn't confirmed: the [sources](#sources) of this document don't cover its page and its fields.
Before S8, someone with a Hardcover account does the registration, and the guide for self-hosters gets the exact names.

### Schedule and limits

| Rule | Value |
|---|---|
| Check of a connection | Every 6 hours, at a random minute |
| "Check now" | At most one time in 15 minutes |
| Complete list of IDs, to find deletions | One time each day |
| Requests to one service | At most 1 per second for the instance, and less when the headers `RateLimit` or `Retry-After` demand it |
| Time for one request | 35 seconds for Hardcover, 15 seconds for others |
| Time for one run | 10 minutes. The next run continues with the cursor. |
| Upload of a file | 10 MiB, with the time limits of a cover upload |
| Parsing | 10 seconds, one file at a time |
| Runs at the same time | 2 in one instance |

- Each request has a `User-Agent` with the name and the version of Art Library, and the contact of the administrator when
  it is configured.
- The next run is a row in the database. A worker takes it with `FOR UPDATE SKIP LOCKED`, so two processes don't start the
  same run.

### Failures

| Failure | Reaction | In the room |
|---|---|---|
| Unknown file format | Nothing stored | A note on the page: "This isn't an export of Goodreads." with the steps to get one |
| Some rows can't be read | The other rows are imported | The packing slip has the row numbers and the reasons |
| Open Library isn't available | The matching waits and continues | The crate is there. Books without a match have plain paper, and the packing slip says "Still looking". |
| The service answers 429 | Wait as long as `Retry-After` | Nothing |
| The service isn't available | Try again after 15 minutes, then with double delays up to 24 hours | After 24 hours, a note on the page with the last success |
| The token isn't valid | The connection stops | The page has a loose connection card: "Connect again" |
| The answer has an unknown form | The run stops and changes nothing | A note: "Hardcover changed. An update of Art Library is necessary." |
| 7 days of failures | The connection pauses | The same note, with "Check now" |

A failure never changes a book, the crate, or a slip that exists.

### Configuration

| Variable | Default | Use |
|---|---|---|
| `SYNC_ADDRESS` | `127.0.0.1:8485` | The address for the gateway and for `federation` |
| `SYNC_GRPC_HOST`, `SYNC_GRPC_PORT` | `127.0.0.1`, `8485` | |
| `SYNC_DB_URL`, `SYNC_DB_USER`, `SYNC_DB_PASSWORD` | As for the other services | |
| `SYNC_MAX_FILE_MIB`, `SYNC_MAX_FILE_ROWS`, `SYNC_MAX_FILE_COLUMNS` | 10, 20,000, 200 | The limits of a file |
| `SYNC_SECRET_KEY_FILE` or `SYNC_SECRET_KEY` | None. Without a key, only file imports work. | The key for the tokens: 32 random bytes |
| `SYNC_HARDCOVER_CLIENT_ID` | None. Without it, there is no connection to Hardcover. | The client ID of the app that the owner of the instance registered |
| `SYNC_USER_AGENT` | `ArtLibrary/<version>` | |
| `SYNC_ALLOWED_PRIVATE_HOSTS` | None | Hosts on the local network, for example a Calibre server. Only the administrator sets it. |

### Tests

- No test uses the network. A connector gets an HTTP client with recorded answers, as in `FakeWeb.kt` of the catalog.
- The fixtures are files that the project writes by hand in the format of each service. They have invented reviews and no
  data of a real person. Files of other projects aren't copied.
- Each parser has a set of hostile files: wrong encodings, a missing column, a formula, a very long field, an open quote,
  1 million columns.
- Property tests for the comparison: the same run two times makes no change, and no sequence of runs overwrites a value
  that the user changed.
- A test runs an import, all bulk actions, and a crash after each step, on the real `library` and `catalog`.
- A manual check with real accounts of the stakeholder comes before each release of a source, because the services change
  without notice.

### Observability

| Metric | Labels |
|---|---|
| Runs: number and time | Kind of the source, result |
| Entries | Kind of the source, new, changed, equal, skipped |
| Matches | Confidence |
| Requests to a service | Service, status |
| Age of the oldest failed connection | Kind of the source |

- Logs have the ID of the source and the run. They never have a title, a review, a private note, a user name of a service, a token, or a
  row of a file.
- The administrator sees the number of connections and failures for each service, not the accounts.

## Security and privacy

### Requests to other hosts

| Kind of source | Rule |
|---|---|
| Fixed service (Hardcover, Open Library) | A constant list of hosts in the code, only HTTPS. The same approach as T-069. |
| User-supplied host (BookWyrm, NeoDB) | The rules below |
| Local network (Calibre) | Only hosts in `SYNC_ALLOWED_PRIVATE_HOSTS` |

Rules for a user-supplied host, against requests to internal addresses (SSRF):

1. HTTPS and port 443 only. No IP address, no user name in the address.
2. The service resolves the name and rejects private, local, link-local, shared, multicast, and mapped addresses, for IPv4
   and IPv6.
3. The connection uses the checked IP address and doesn't ask DNS again.
4. At most 3 redirects, each with the same checks. A token goes only to the host that issued it.
5. At most 5 MiB for an answer after decompression, and 15 seconds.
6. XML without document types and external entities.
7. The error for the user doesn't have the answer of the host or the reason of a connection failure.

The federation design needs the same HTTPS client (its package F2), so `services/common` holds it. The first releases have
only fixed hosts and don't need it.

### Files

| Risk | Rule |
|---|---|
| Large file | 10 MiB, 20,000 rows, and 200 columns, which the instance can change, and 100,000 characters in a field. The parser reads row by row and stops at the limit. |
| Zip bomb | The first releases reject zip files and Excel files by their first bytes. A later zip source has limits: 100 files, 50 MiB unpacked, counted while reading, no nested zip, no file names used as paths. |
| Encoding | UTF-8, or UTF-16 with a byte order mark. If the text isn't valid UTF-8, the parser uses Windows-1252, and the packing slip shows three titles for a check. |
| Formula in a cell (CSV injection) | The import never evaluates a cell. It removes only the exact form `="…"` from ISBN columns. The text stays unchanged in the database. A future export of our data must [escape cells][owasp-csv] that start with `=`, `+`, `-`, `@`, a tab, or a line break. |
| HTML in a review | Changed to plain text. The web app never renders it as HTML. |
| Wrong type | The content decides, not the name or the content type of the upload |
| The file itself | Only in memory. The service stores the entries and the hash, not the file. |

### Tokens

- AES-256-GCM with a random nonce for each value. The account and the source are the additional data, so a value can't
  move to another row.
- The key is outside the database. A copy of the database doesn't give valid tokens.
- Each value has the ID of its key. A new key encrypts new values, and a task changes the old ones.
- No route returns a token, and no log has one.
- When the user disconnects, the service revokes the token at the source and deletes it.

### What leaves the instance

| Receiver | Data |
|---|---|
| The connected service | The token and the queries for the own data. No data from the library here. |
| Open Library, Google Books | ISBNs, titles, and authors of the imported books, from the address of the server. No user name. The packing slip says so, because an import sends the whole collection in a short time. |
| Others | Nothing |

### What friends see

- The private notes are never part of it. [Library model 2](library-model-2.md#private-notes) has the barriers and their
  tests.
- The crate, the slips, the delivery book, and the names of the connected services are never part of the library that a
  friend reads. `SharedLibrary` gets no field for them.
- A shelved book follows the rules of all books: hidden books and the switches for ratings, dates, and reviews.
- Friends see an imported review as soon as the book is on a shelf. The packing slip says so before the first shelving.
- A rating and a review without a read follow the switches for ratings and reviews.
- An entry that is private at the source arrives hidden (P-075).

## Delivery plan

The names have an `S`. The size is relative: S is about one small work package, M is two, L is four. The packages I1 and I2
of the [roadmap](roadmap.md) have these parts:

| Roadmap | Parts |
|---|---|
| I1: Goodreads file | S3, S4, S5 |
| I2: continuous sync with Hardcover | S6, S8 |

| ID | Work package | Depends on | Size | What works after it |
|---|---|---|---|---|
| L1 | Ratings in steps of 0.25, a read without a date, the opinion, and the private notes. See [Library model 2](library-model-2.md#steps). | | L | The library can hold all facts of an import |
| S2 | **Done.** `catalog`: batch lookup, background queue, slow cover download. See [Batches of ISBNs](architecture.md#batches-of-isbns). | | M | The bulk list of ISBNs in the card catalog is fast |
| S3 | Contracts: `.proto` of `sync`, gateway types, client interface with an in-memory implementation, `PlaceImported` and `UndoImported` in `library` | L1 | M | The web work can start |
| S4 | `sync` service with the Goodreads file: parser, matching, crate, journal, routes | S2, S3 | L | An import through the API |
| S5 | Web: delivery book, porter's trolley, dividers, packing slip, bulk actions, undo | S3, L2, F5, WP5b-2 | L | **Release 1:** import from Goodreads |
| S6 | Repeated imports: comparison, slips, `GetImportState`, `ApplyImported` | S4, S5 | M | **Release 2:** a new Goodreads file updates the room |
| S7 | StoryGraph file | S4 | S | Import from StoryGraph |
| S8 | Hardcover connection: app of the instance owner, tokens, device flow, schedule, failures, connection card, setup guide | S6 | L | **Release 3:** the first continuous sync |
| S9 | Files of Hardcover, LibraryThing, Open Library, and BookWyrm | S4 | S each | More imports |
| S10 | Public reading log of Open Library, off until the administrator turns it on (P-056) | S8 | S | The second connection, without a token |
| S11 | User-supplied hosts from a list of the administrator (P-056): safe client, NeoDB | S8, F2 | M | The first source for all art forms |
| S12 | Calibre on the local network | S8 | M | Local e-books |

- S5 needs F5, because F5 builds the door, and the porter's trolley stands at the door.
- S5 needs L2, because an imported book shows its undated reads, its opinion, and its private notes in the room.
- S4 doesn't need L2 or F5. After S3, S4 and S5 can run at the same time.
- S7 and S9 need no web work, except for a page in the delivery book.
- Kindle, Audible, Apple Books, Google Play Books, Libby, and Literal have no package. Each one needs a real file or a
  user who asks for it.

A part of S4 exists in `services/sync`, as a module without a server. No route and no image has it yet:

| Part | Code | What it does |
|---|---|---|
| Parser | `file/GoodreadsFile.kt` | Reads the export file with the limits of [Files](#files) |
| Mapping | `GoodreadsMapping.kt` | The tables of [Mapping](#mapping). What the packing slip has to say is a mark on the facts of the book. |
| Runs and entries | `ImportSource.kt`, `Imports.kt` | Compares a file with the entries, and writes the journal |
| Store | `ImportStore.kt` | In memory. The database of `sync` takes its place. |
| Deliveries | `Imports.deliver`, `OwnLibrary.kt` | Each entry with an ISBN becomes a line of a delivery of `library`, with at most 500 lines for each delivery. An entry without an ISBN stays in the state "Matching". `library` gets only the ISBNs. |
| Access | `OwnLibrary.checkCanAddBooks` | An account that can't add a book can't import |

An entry gets the key of its delivery before the call to `library`. So a second try after a lost answer finds the same delivery. When the waiting
deliveries of the account have no space, the entry stays in the state "Matching", and the next call goes on with it.

Before S4 starts, the project needs one real export file of Goodreads and one of StoryGraph, to confirm:

- the date of a read with only a year or a month
- several dates in "Dates Read"
- the encoding and the line breaks in reviews

## Risks

| Risk | Answer |
|---|---|
| **Goodreads removes or cuts the export**, as it removed the API and the feeds | Release 1 comes early. The design doesn't depend on one source. The docs of the project recommend an export soon, because the file stays valid. |
| The Hardcover API changes in beta, or Hardcover ends the app of an instance | Strict checks of the answers, flat queries, the CSV file as the fallback. The end of one app has no effect on other instances. |
| The setup of an own app is too much work for a self-hoster | The setup steps are on the page in the delivery book. The file import works without an app. |
| Many wrong matches in old or non-English libraries | The confidence levels, the measurement with sample files in S4, and the plain paper books |
| Open Library blocks the instance during a large import | Batch lookup, background queue, slow covers |
| 2,000 books at once make the room slow or the task boring | Bulk actions, and the limit of the top layer |

## Proposed changes in other documents

The coordinator adds these rows and sections.

New technical rows in the decision log:

| Decision | Reason |
|---|---|
| A source must have a documented export, feed, or API. Art Library doesn't read web pages of a service, use session cookies, or use private APIs. | The terms of the services, and sources that don't break without notice. |
| A new service `sync` owns the sources, tokens, entries, slips, and the journal. This row adds to T-006. | It is the only service with tokens, and its work is slow and fails often. |
| Imported books wait in `sync` until the user shelves them. The library has no "inbox" place. | P-037 and T-036: an item in the library always has a visible place. |
| A sync compares the last value of the source, the new value, and the value here. It never overwrites a value that the user changed. | The library belongs to the user. |
| The catalog has a batch lookup for ISBNs, and imports wait behind the lookups of users. This row adds to T-070. | Open Library asks clients not to send hundreds of requests for single books. |
| An import stores the matched editions before the user shelves the books. This row adds to T-038. | The user selected the editions at the source, and the crate shows their covers. |
| Tokens of other services are encrypted with a key from the configuration. | A copy of the database doesn't give access to the accounts of the users. |
| The connection to Hardcover uses the OAuth device flow with the client ID of the app that the instance owner registered. | P-074. It works without a public address, and Hardcover asks apps not to use personal keys. |

Sections in the other documents:

| Document | Change |
|---|---|
| `product.md` | A new section "Import", and the delivery book, the porter's trolley, the packing slip, and the slip in "World objects" |
| `architecture.md` | "Services", "Data", "Configuration", "Time limits", and "HTTP API" change with the work packages. The upload of a file needs its own body limit. |
| `roadmap.md` | A table with S3 to S12 for I1 and I2 |

## Sources

All pages were opened or searched on 2026-12-23. Limits of the check:

- `librarything.com`, `literal.club`, `hardcover.app`, and `docs.hardcover.app` refuse automated requests. The facts about
  Hardcover come from the [public repository of its documentation](https://github.com/hardcoverapp/hardcover-docs). The
  facts about LibraryThing, Literal, and the help pages of Goodreads come from search results of the same pages. Read the
  terms of LibraryThing in a browser before S9.
- The terms of service of Hardcover weren't readable. Read them in a browser before S8.
- No terms for automated access were found for Kobo, Audible, and Libby.
- The fields of the files come from public sample files in the repositories of BookWyrm and NeoDB. No real export was
  available.
- The two tests of the batch lookup used the public API of Open Library with six known ISBNs.

[gr-rss]: https://help.goodreads.com/s/announcements/a03ar00001MMNGwAAP/rss-feeds-have-been-retired
[gr-api]: https://help.goodreads.com/s/article/Does-Goodreads-support-the-use-of-APIs
[gr-export]: https://help.goodreads.com/s/article/000001100
[gr-full]: https://help.goodreads.com/s/article/000001596
[gr-terms]: https://www.goodreads.com/about/terms
[sg-api]: https://roadmap.thestorygraph.com/requests-ideas/posts/an-api
[sg-kobo]: https://roadmap.thestorygraph.com/features/posts/kobo-x-the-storygraph
[sg-terms]: https://app.thestorygraph.com/terms-of-service
[ryot-sg]: https://github.com/ignisda/ryot/blob/main/apps/docs/src/importing/storygraph.md
[lt-dev]: https://www.librarything.com/services
[lt-json]: https://www.librarything.com/developer/documentation/bookjson
[lt-export]: https://www.librarything.com/more/import
[lt-terms]: https://www.librarything.com/privacy
[ol-mybooks]: https://openlibrary.org/dev/docs/api/mybooks
[ol-api]: https://openlibrary.org/developers/api
[ol-covers]: https://openlibrary.org/dev/docs/api/covers
[hc-start]: https://docs.hardcover.app/api/getting-started/
[hc-oauth]: https://docs.hardcover.app/api/oauth/
[hc-userbooks]: https://docs.hardcover.app/api/graphql/schemas/userbooks/
[hc-sync]: https://docs.hardcover.app/sdk/typescript/0.1/guides/sync-a-library/
[hc-export]: https://roadmap.hardcover.app/feature-requests/posts/csv-export
[bw-code]: https://codeberg.org/bookwyrm-social/bookwyrm
[bw-rss]: https://codeberg.org/bookwyrm-social/bookwyrm/src/branch/main/bookwyrm/views/rss_feed.py
[bw-ap]: https://docs.joinbookwyrm.com/activitypub.html
[neodb]: https://github.com/neodb-social/neodb
[neodb-api]: https://neodb.net/api/
[amazon-data]: https://digprjsurvey.amazon.com/csad/help/node/TP1zlemejtTn6pwYKS
[amazon-terms]: https://www.amazon.com/gp/help/customer/display.html?nodeId=GLSBYFE9MGKKQXXM
[apple-data]: https://support.apple.com/en-us/102208
[gbooks]: https://developers.google.com/books/docs/v1/using
[google-portability]: https://developers.google.com/data-portability/schema-reference/play
[kobo-sg]: https://help.kobo.com/hc/en-us/articles/40276991427223-Sync-Your-Kobo-Reading-Progress-with-StoryGraph
[libby]: https://help.libbyapp.com/en-us/6207.htm
[calibredb]: https://manual.calibre-ebook.com/generated/en/calibredb.html
[opds]: https://specs.opds.io/opds-1.2
[owasp-csv]: https://community.owasp.org/attacks/CSV_Injection
