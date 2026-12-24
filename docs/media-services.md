# Outside services for movies, series, and video games

Status: proposal for the exploration MG0 of the [roadmap](roadmap.md). Nothing here is decided. The note is the sibling of
[Import and sync from other book services](import-sync.md) and uses its terms: source, entry, delivery crate, slip.

The IDs in parentheses point to the [decision log](DECISIONS.md). The facts about services were read on 2026-12-24. The
[sources](#sources) say how each page was read. **Not verified** marks a claim without a readable official page. This note isn't legal advice.

## Recommendation

| Need | First choice | Second choice | Reason |
|---|---|---|---|
| Data and posters for movies and series | TMDB, with a key of the instance owner | TVmaze for series, Wikidata for movies. Both need no key. | TMDB finds a title by its IMDb, TheTVDB, or Wikidata ID, and has posters. TVmaze permits storing its pictures without a time limit. |
| Data and covers for games | IGDB, with a free application of the instance owner | Wikidata, without pictures | IGDB has editions, platforms, and the IDs of the stores. Wikidata is free of rights and links Steam to IGDB. |
| First import for movies | The export file of Letterboxd | The export files of Trakt and IMDb | More than 30 million members, and an official export |
| First import for games | The Steam library, through the official API | A CSV file from Playnite | No other large store has an official way that this check could confirm |
| First sync for movies and series | Trakt, only into the instance | Simkl | Trakt names self-hosted sync tools as a permitted use and gives free keys |
| First sync for games | Steam, the same connection as the import | None | Only the owned games and the hours change |
| Export | One ZIP file with JSON for everything, plus CSV files for other services | | Complete for a move, and readable for other tools |

Four facts shape the design:

1. **Borrowed data has an end date.** TMDB forbids a copy older than 6 months. The rule for IGDB isn't clear, and the strict reading is 24
   hours. The room must work when a poster or a description goes away.
2. **The own data never depends on a service.** The title, the year, the IDs, the ratings, the dates, and the notes of the user stay
   in the library when a service closes.
3. **Services close often.** TV Time closed on 2026-07-15. The data API of Giant Bomb is off. MobyGames sells its keys. Trakt
   made new keys a paid function in July 2026 and opened them again in the autumn. The New York Times agreed on 2026-12-07 to buy Letterboxd.
4. **No service has a picture of a spine.** The room makes the spine from the title and the colors, as for books (T-016).

**One action for the stakeholder before the first release with games:** ask IGDB in writing (`partner@igdb.com`) if a self-hosted instance may store
data and covers for more than 24 hours.

## Services at a glance

The color answers one question: can each owner of an instance use the service with an own free key, or without a key, under its
published terms (P-056, P-074)?

- 🟢 Yes
- 🟡 Yes, with a condition or an open point
- 🔴 No

### Sources of data and pictures

| Service | Media | Color | Reason |
|---|---|---|---|
| TMDB | Movies, series | 🟢 | Free key for non-commercial use. A copy lives at most 6 months. Logo and notice are required. |
| TVmaze | Series | 🟢 | No key. License CC BY-SA. Pictures can stay "indefinitely". |
| Wikidata | All | 🟢 | No key. License CC0. Almost no posters or covers. |
| Trakt | Movies, series | 🟢 | Free key. Stored pictures are required, without a fixed time limit. The app must not become a copy of its catalog. |
| IGDB | Games | 🟡 | Free key, but it needs a Twitch account with two-factor sign-in. The storage rule isn't clear. |
| RAWG | Games | 🟡 | Free key, 20,000 requests each month. A link on each page with its data. Its terms forbid "further distribution in any way". |
| TheTVDB | Series, movies | 🔴 | A negotiated contract, or a paid subscription of each user ($11.99 each year). Its owner closed TV Time. |
| MobyGames | Games | 🔴 | Keys only with a subscription |
| Giant Bomb | Games | 🔴 | The data API isn't available since the site became independent |
| Steam store pages | Games | 🔴 | No documented API for the store data and the covers of all games |

### Places where people keep their history

| Service | Media | File | Sync | Color | Reason |
|---|---|---|---|---|---|
| Letterboxd | Movies | Yes | No | 🟢 file, 🔴 API | The API isn't open for "private or personal projects" |
| Trakt | Movies, series | Yes | Yes | 🟢 | Self-hosted sync is on its list of permitted uses |
| Simkl | Movies, series, anime | Not verified | Yes | 🟡 | Free key. It forbids checks on a timer without an action of the user. |
| IMDb | Movies, series | Yes | No | 🟢 file | CSV for ratings and for lists |
| TV Time | Series | Old files only | No | 🟡 | Closed. Some users still have a saved export. |
| Jellyfin | Movies, series | No | Yes | 🟢 | The own server of the user, on the home network |
| Steam | Games | No | Yes | 🟢 | Official API with a free key. The game details of the profile must be public. |
| Playnite | Games | Yes, with an add-on | No | 🟢 file | Local program that merges many stores |
| Backloggd | Games | No | No | 🔴 | The export is an open wish on its roadmap |
| GOG, Epic | Games | Not verified | No | 🔴 | No official way for the own library found |
| PlayStation, Xbox, Nintendo | Games | Not verified | No | 🔴 | Only unofficial ways found, see [Consoles](#consoles) |

The table [More services](#more-services) has the colors of the smaller ones.

**What covers most users:** Letterboxd, Trakt, and IMDb for movies and series, and Steam plus one CSV format for games. This is an estimate.
Only Letterboxd has a current number of members: "more than 30 million" in June 2026.

## Questions for the stakeholder

The first option is the default. The work uses it until the stakeholder answers.

| ID | Question | Default | The alternative, and its cost |
|---|---|---|---|
| MQ1 | Which source has the data for movies and series? | TMDB with a key of each instance owner. Without a key: TVmaze and Wikidata. | Only sources without a key: simpler setup, but movies have no posters. |
| MQ2 | How long does an instance keep data and covers of IGDB before IGDB answers? | 30 days, then a refresh. Ask IGDB now. No public instance before the answer. | 24 hours: safe under the strictest reading, but each active library loads its covers again each day, and covers disappear when IGDB is offline. |
| MQ3 | Which import for movies comes first? | The Letterboxd ZIP file, then the Trakt ZIP file, then IMDb | IMDb first: also series, but without watch dates |
| MQ4 | Which sync comes first? | Trakt, one way into the instance, every 6 hours | Simkl: a check only while the user is in the room. Or Jellyfin first: nothing leaves the home network, but only its own files count. |
| MQ5 | How do games arrive first? | The Steam connection, then one documented CSV format that also takes Playnite files | CSV first: all stores at once, but only for users of Playnite on Windows |
| MQ6 | What happens to the many Steam games that the user never started? | They wait in the crate behind their own divider. The bulk action takes only played games. | All games go to a shelf: complete, but hundreds of unplayed games fill the room. |
| MQ7 | Does a game with played hours become "finished"? | No. It arrives without a status, and the user decides for each game or for the group. | Guess the status from the hours: less work, many wrong statuses. |
| MQ8 | Does a rating without a watch date create a watch? | Yes, a watch without a date (as P-069). The day of the rating is never a watch date. | Use the day of the rating: more dates, many of them false. |
| MQ9 | What does a friend see when the poster comes from a service? | The friend's instance shows its own copy, or a designed cover. The owner's instance sends only the title, the year, and the IDs. | Send the picture as for books: nicer visits, but the terms of IGDB forbid it under the strict reading, and those of TMDB leave it unclear. |
| MQ10 | Does the export contain the private notes? | Yes in the JSON file, with a switch to leave them out. Never in the CSV files. | Off at the start: safer when a user shares the file, but a move to another instance loses the notes without a warning. |
| MQ11 | How do platforms appear on a game? | Plain text, for example "PlayStation 5", in the type of the room. No logos and no copied box design. | Logos: more realistic, but they need permission. |
| MQ12 | Who writes to an outside service? | Nobody in the first version. A sync only reads. | Two-way sync: convenient, but a mistake here changes the history there. |

## Details for builders

Parts A to F of the research follow. Rules of [import-sync.md](import-sync.md) hold without a repetition here, unless this note
says otherwise.

## More services

The colors have the meaning of [Services at a glance](#services-at-a-glance).

| Service | Media | Color | Reason |
|---|---|---|---|
| OMDb | Movies, series | 🟡 | Free key, CC BY-NC. Posters only for paying patrons. |
| IMDb datasets | Movies, series | 🟡 | Free files for personal, non-commercial use. No pictures. |

| Service | Media | File | Sync | Color | Reason |
|---|---|---|---|---|---|
| Netflix | Movies, series | Yes | No | 🟡 | A data request. Titles without IDs. |
| Plex | Movies, series | No | Yes | 🟡 | The server is local, but the sign-in uses the account service of Plex |
| Kodi | Movies, series | Not checked | Not checked | 🟡 | Local program of the user |
| JustWatch | Movies, series | Not verified | No | 🔴 | No official export found |
| MyAnimeList | Anime | Yes | Possible | 🟡 | XML export. The API needs an own client ID. |
| AniList | Anime | No | No | 🔴 | Its terms forbid the API for other list or tracker services, "including both user data and media data" |
| GOG Galaxy | Games | Only unofficial scripts | No | 🟡 | The scripts read the local database of the program |
| Grouvee | Games | Yes | No | 🟢 file | CSV with shelves, dates, and hours |
| HowLongToBeat | Games | Yes, not verified in its docs | No | 🟡 | Another open-source tool reads the CSV file |
| Infinite Backlog | Games | Yes, not verified in its docs | No | 🟡 | Third-party reviews name a CSV export |
| itch.io | Games | No | Possible | 🟡 | Official API. The list of purchases needs the permission of the user. |

## Sources of titles

### Movies and series

| | TMDB | TVmaze | Wikidata | Trakt |
|---|---|---|---|---|
| Titles in languages | Yes | Partly, not checked | Yes | Yes, as translations |
| Year, runtime, genres | Yes | Yes | Partly | Yes |
| Cast and crew | Yes | Yes | Partly | Yes |
| Seasons and episodes | Yes | Yes | Few | Yes |
| IDs of other sources | IMDb, TheTVDB, Wikidata | IMDb, TheTVDB | All, as statements | IMDb, TMDB, TheTVDB |
| Age rating | Yes, for each country | Not checked | Partly | Not checked |
| Poster | Yes, for example 500 pixels wide | Yes: "medium" and "original" | Rarely | Yes, as WebP |
| Key | One for each owner | None | None | One for each owner, with a verified GitHub account |
| Limit | About 40 requests per second, "could change at any time" | At least 20 requests in 10 seconds | Fair use, with a `User-Agent` | 500 requests in 5 minutes |
| Storage | At most 6 months | No limit for pictures | No limit | No fixed limit. Delete when the integration ends. |
| Complete download | Not used | Index of shows, in pages | Yes | No, forbidden |

**TMDB**

- The [API terms][tmdb-terms] (2023-10-20) forbid to "Cache, for longer than 6 months, any information". After the end of the
  license, the app must "delete or otherwise purge all TMDB Content".
- They forbid commercial use without a contract. Examples: a fee for the application, advertising, or paid access. TMDB
  decides what is commercial. A free, self-hosted instance fits. A public instance that takes money doesn't.
- They forbid derivatives of the content, and use "in connection with" machine learning.
- Uncertain: is a smaller copy of a poster, or a spine in the colors of a poster, a derivative? The terms don't answer this.
  A smaller copy is normal for each app. The risk is low for a private instance. The legal work for a public instance must check it (P-078).
- The `find` call takes an IMDb, TheTVDB, or Wikidata ID, so a matching with IDs needs one request for each title.

**TVmaze** is the reason that series work without a key. Its [API page][tvmaze] says: "Images can safely be cached indefinitely". The data
has the license CC BY-SA. When an export or a public page contains its texts, the license comes with them. So the export has none of them.

**Trakt** needs a key anyway for the sync. Its staff [confirmed in November 2026][trakt-943] that an app can show its posters, "must cache them",
and has "no fixed cache duration". It can become the second source with posters for movies. It isn't in the first version, because the pixel
size of its posters isn't documented.

**Not selected**

| Service | Reason |
|---|---|
| TheTVDB | Contract or paid users. The company behind it closed TV Time. |
| OMDb | Posters only for patrons. It adds nothing to TMDB. |
| IMDb datasets | No pictures, large daily files. Useful only as an offline list of IMDb IDs. |

### Games

| | IGDB | Wikidata | RAWG |
|---|---|---|---|
| Titles, other names, regional names | Yes | Yes | Not checked |
| Platforms and release dates | Yes, for each platform and region | Partly | Yes |
| Editions, remakes, remasters, bundles, add-ons | Yes, as a type and as links | Partly | Not checked |
| IDs of stores | Yes, as external games | Yes, for example the Steam app ID | Not checked |
| Age rating | Yes, with the organization | Partly | Not checked |
| Cover | `cover_big`: 264 × 374. With `_2x`: 528 × 748. | No | Yes |
| Key | Client ID and secret of a Twitch application | None | One key |
| Limit | 4 requests per second, 500 records in one request | Fair use | 20,000 requests each month |

**IGDB**

- [Access][igdb-docs] is free for non-commercial use "under the terms of the Twitch Developer Service Agreement". The owner of the instance needs a
  Twitch account with two-factor sign-in and creates a "Confidential" application. No public address is necessary.
- The storage rule has three texts that don't agree:

| Text | Content | How it was read |
|---|---|---|
| [Agreement of Twitch][twitch-dsa] (2024-12-04), Schedule 1, C | No copies, except with written permission, or as a cache for "only a twenty-four hour time period without further sharing it with third parties" | Page |
| FAQ on `igdb.com/api` | Local storage is permitted, and IGDB prefers it | Only a summary in a search result. The page refuses automated requests. |
| Benefits of the paid partnership, same page | "Store data on your servers" is a benefit for partners | As above |

- Schedule 1 is for "Twitch APIs" found at `dev.twitch.tv`. IGDB has another address, so it isn't certain that the schedule applies.
- The FAQ can count as the written permission that the agreement mentions. Only an answer of IGDB settles it.
- The design has a maximum age for each source as a setting. A strict answer then changes one number.
- IGDB keeps the file of a replaced picture for 30 days. This is the reason for the default of 30 days.

**Wikidata as a bridge.** A count on 2026-12-24 gave 133,351 items with a Steam app ID. Of these, 123,044 (92 percent) also have an IGDB ID. So
Wikidata can match most Steam games that it knows without a request to IGDB. It doesn't know every Steam game.

**Not selected:** RAWG has terms from 2021 that forbid distribution and copies to another server for publication. MobyGames is paid, and
Giant Bomb is offline. SteamGridDB has many covers from users, but its terms weren't readable, and a game publisher had pictures removed there.

### What the room needs

| Need | Rule |
|---|---|
| Front | One poster or cover. 500 pixels are enough for a front of about 400 pixels. The catalog keeps the sizes `small`, `medium`, and `large`. |
| Spine | Made from the title and the colors. No service has one. |
| No picture | A designed front with the title, the year, and the platform. This is a normal state, not an error. |
| Own picture | The user can upload one, as for a book (P-022). It never expires. |
| Late or changed picture | P-119 holds: the front changes when the user takes the item, or opens the room again. |

## Storage of borrowed data

The catalog keeps two kinds of data apart:

| Kind | Content | Origin | Life |
|---|---|---|---|
| Permanent record | Title, year, kind, platform, IDs at all sources | The user, the import file, or Wikidata (CC0) | Until the item is gone |
| Borrowed record | Description, cast, crew, runtime, episode titles, pictures | TMDB, IGDB, TVmaze | Until the maximum age of its source |

| Source | Maximum age | Refresh | Setting |
|---|---|---|---|
| TMDB | 180 days | From day 150 | The setting can only make it shorter |
| IGDB | 30 days, see MQ2 | From day 25 | Shorter down to 24 hours |
| TVmaze | None for pictures, 30 days for data | On the change of a show | |
| Wikidata | None | On request | |

- Each borrowed record has the source, the time of the download, and the end date. A task refreshes the records that an item uses, and deletes the
  others at the end date.
- 3,000 movies need about 20 requests to TMDB each day. 500 games fit in one request to IGDB, plus the changed covers.
- When a source is offline until the end date, the record goes. The item then has its permanent record and the designed front.
- When the administrator removes the key of a source, the catalog deletes the borrowed records of this source.
- A backup contains borrowed data. After a restore, the task checks the end dates before the first answer.
- The cover key is the hash of the picture (T-032), so two sources can share a file. The catalog deletes a file only when no record uses it.
- This is different from books, where an edition stays for good.

## Imports

### Letterboxd

| Topic | Fact |
|---|---|
| Way | Settings → Data → Export your data, only in a desktop browser. The result is a ZIP file. |
| Files | `diary.csv`, `watched.csv`, `ratings.csv`, `reviews.csv`, `watchlist.csv`, `profile.csv`, `comments.csv`, and the directories `lists`, `likes`, and `deleted` |
| Columns, as expected | `Date`, `Name`, `Year`, `Letterboxd URI`, `Rating`, `Rewatch`, `Tags`, `Watched Date`, `Review`. **Not verified** in an official text. A real file must confirm them. |
| IDs | No IMDb ID and no TMDB ID in the descriptions of the files. The matching uses the title and the year. |
| Rating | 0.5 to 5 in half stars |
| API | "By request only", and not for "private or personal projects" |
| RSS feed | Official for each profile, but only the new entries. It isn't in the first version, because a gap loses entries. |
| Lost | Likes, comments, tags, the privacy of an entry |

- The import reads `diary.csv`, `reviews.csv`, `ratings.csv`, `watched.csv`, `watchlist.csv`, and `lists`. It never reads `deleted`, `comments.csv`, and `profile.csv`.
- A movie that is only in `watched.csv` gets a watch without a date.
- The link in `diary.csv` points to the diary entry, not to the movie. So the title with the year connects the files.
- Safari can unpack the ZIP file. The import also accepts the single CSV files.

### Trakt file

- Trakt has an own export as a ZIP file with JSON files: history, ratings, watchlist, lists, collection, and comments. The way is
  `app.trakt.tv/settings/data`. An open-source tool documents it. **Not verified** on a page of Trakt, also not for free accounts.
- Each item has the IDs of Trakt, IMDb, TMDB, and TheTVDB, so the matching is almost always sure.
- The times are in UTC. The import asks for the time zone one time, because an evening can be another day in UTC.

### IMDb

- The official help names an "Export" button on the page "Your Ratings". Another open-source tool describes the same button for lists and the watchlist.
- Columns in the test data of an open-source tool: `Const`, `Your Rating`, `Date Rated`, `Title`, `Original Title`, `Title Type`, `Year`, `Directors`, and others.
- `Const` is the IMDb ID, so the match is sure. `Title Type` separates movies, series, and episodes.
- `Date Rated` isn't a watch date (MQ8). On the watchlist, `Created` isn't a watch date either.

### Other services for movies and series

| Service | Decision |
|---|---|
| TV Time | One parser for the saved file `tracking-prod-records-v2.csv`, when a user asks for it. The service gives no new files. |
| Netflix | Later. `ViewingActivity.csv` has titles as text, also trailers and other profiles of the household. The import must ask for the profile. |
| Other streaming services | Not checked. Each one needs a data request and a real file. |
| MyAnimeList | Later. XML with the MyAnimeList ID, score from 1 to 10, status, and dates. It needs a map of IDs to TMDB. |

### Steam

| Topic | Fact |
|---|---|
| Call | `IPlayerService/GetOwnedGames` with the app names and the played free games |
| Fields | App ID, name, total minutes, minutes of the last 2 weeks |
| Missing | Purchase date, rating, review, status, start and end dates |
| Condition | Steam returns the list only when the game details "are visible to you". So the user sets "Game details" to public. |
| Key | Free for each Steam account, with a domain name. The [terms][steam-terms] forbid to share it "with any third party". |
| Limit | 100,000 requests each day |
| Duties | A privacy notice, only data of users who ask for it, and no look of an official product |
| Not included, or not verified | Games that a family member shares, the wishlist, and the purchase date |

- The owner of the instance has one key (P-074). The other users give only the address of their public profile. They never give a key.
- With the key of the profile owner, a private profile can work. Reports of users don't agree, so the design doesn't use it.
- The user signs in at Steam (OpenID) or types the profile address. Sign-in proves that the profile belongs to the user, but it needs an address
  that the browser reaches. The first version takes the profile address, because the list is public anyway.
- Achievements aren't in the first version. They need one request for each game.

### Playnite and other files for games

- Playnite is a local program for Windows that merges Steam, GOG, Epic, Xbox, and other stores. This gives the user one file for all of them.
- Its own backup is for Playnite only. The add-on "Library Exporter Advanced" writes a CSV file, and the user selects the columns.
- So the instance defines its own small CSV format, and the guide says which columns to select in Playnite:

| Column | Required | Example |
|---|---|---|
| `Title` | Yes | `Example Quest` |
| `Year`, `Platform`, `Store` | No | `2021`, `PC`, `GOG` |
| `SteamAppID`, `IgdbID` | No | `620` |
| `Status` | No | `playing` |
| `Minutes` | No | `1250` |
| `Rating10` | No | `8.25` |
| `Finished` | No | `2024-05-01` |
| `Review`, `Shelf` | No | |

| Service | Columns that a parser needs |
|---|---|
| Grouvee | `name`, `shelves`, `rating`, `review`, `dates` (start, end, seconds), `statuses`, `giantbomb_id`. The fields with several values are JSON inside a cell. |
| HowLongToBeat | `Title`, `Platform`, `Playing`, `Backlog`, `Replay`, `Completed`, `Retired`, `Start Date`, `Completion Date`, `Progress`, `Review`, `Review Notes`, `Storefront` |

Both lists come from open-source tools that read the files.

### Consoles

| Platform | Unofficial way | Why not |
|---|---|---|
| PlayStation | `psn-api`, PSNAWP | The tools use a sign-in token from the website. One calls itself "unofficial and reverse-engineered". |
| Xbox | OpenXBL | "Not affiliated with Microsoft or Xbox". It is a central service between the instance and the user, against P-056. |
| Nintendo | Not checked | No official API found |
| Epic, GOG | Tools that read the launcher or a private API | No documented way for other apps found |

The rule of the book import holds: no web pages, no session cookies, no private APIs. A console player uses Playnite, a CSV file, or adds games by hand.
A data request under privacy law can give files at all these companies. Their content wasn't checked.

### Local media servers

- Jellyfin gives the played movies and episodes with their IDs through `/Users/{id}/Items`, with a token of the user.
- Plex has an API on the server. The sign-in uses the account service of Plex, and webhooks need the paid Plex Pass.
- The host is on the home network, so only hosts in `SYNC_ALLOWED_PRIVATE_HOSTS` are possible.
- A server knows only what was played on it. "Played" can also mean "marked as played", and only the latest date exists.

## Mapping

### Ratings

The scale here is 1 to 10 in steps of 0.25 (P-067). A value between two steps goes up (P-070). The lowest rating is 1.

| Source | Scale | Rule | Example |
|---|---|---|---|
| Letterboxd | 0.5 to 5, half stars | × 2 | 3.5 → 7. 0.5 → 1. |
| Grouvee | 1 to 5 | × 2 | 4 → 8 |
| IMDb, Trakt, Simkl, MyAnimeList | 1 to 10, whole | Same value. 0 means no rating. | 8 → 8 |
| TMDB file | 0.5 to 10, half steps | Same value, at least 1 | 7.5 → 7.5 |
| HowLongToBeat | 0 to 100 | ÷ 10, up to the next quarter. 0 means no rating. | 83 → 8.5 |
| Netflix | Thumbs | Not imported. The packing list shows them. | |
| Steam | Recommended or not | Not imported | |

The entry keeps the original value, so a later sync never makes a slip because of the conversion.

### Fields

| Fact at the source | Here |
|---|---|
| Watched on a day, finished on a day | A watch or a playthrough with this day |
| Watched or completed, without a day | One without a date (P-069) |
| Rewatch, replay | One more watch or playthrough. The rating and the review of the entry stay with it. |
| Watchlist, wishlist, plan to watch | The wishlist |
| Owned game, collection | A shelf |
| Watching, playing | The status for "in progress" |
| Dropped, retired, hold | Dropped, postponed |
| Review | Text without HTML. The spoiler mark becomes the first line "Spoilers". |
| List, shelf | A divider in the crate |
| Tags | Not imported, as for books |
| Private note | The private field. Friends never see it (P-075). |
| Private entry | Arrives hidden from friends (P-075) |
| Minutes played | A number for each store. The item shows the sum. It isn't a playthrough. |
| Watched episode | A watch of this episode, with its date |
| Achievements, price, purchase date | Not imported in the first version |

- **Series:** the entry in the crate is the series, never one box for each episode. The episodes travel inside the entry.
- A series is "watched" only when the source says so, or when all released episodes are watched. A new season never removes the status.
- A rating of an episode or a season needs a place in the model. Without one, the packing list shows the number of such ratings.
- The exploration of the model decides if a season is an item of its own. The import works with both answers, because the entry keeps the episodes.

## Matching

The first step with a result wins:

1. The source knows the entry already.
2. An ID that the catalog has: TMDB, IMDb, TheTVDB, TVmaze, IGDB, Steam app ID.
3. An ID through Wikidata, for example Steam to IGDB.
4. An ID through the main source: `find` of TMDB, or the external games of IGDB.
5. Title, year, and kind. For games also the platform.
6. No match: the entry waits in the crate with the text of the source (P-088).

| Level | Rule | In the crate |
|---|---|---|
| Sure | Steps 1 to 4 with one result | The item with its front |
| Likely | Equal title, and an equal year. For movies the year can differ by 1, because of festival and regional releases. | A strip: "Is this your movie?" |
| Unsure | Several results, another year, or a similar title | Plain paper, and up to three index cards |
| None | No result | Plain paper with the text of the source |

Special rules:

| Case | Rule |
|---|---|
| Remake, remaster | Different games. The year and the ID decide. The title alone is never "sure". |
| Edition such as "Game of the Year" | The entry links to the main game. The name of the edition stays as a text. |
| Bundle | One entry. The import doesn't split it. |
| Add-on, soundtrack, demo, tool | Left out by default. The packing list shows the number and brings them back. |
| Regional title | The matcher compares all names of the title. The room shows the title of the user's language, and the original title is on the card. |
| Movie or series with the same name | The kind must be equal. Without a kind, the match is unsure. |
| A mini-series or a special that one source calls a movie | The IMDb ID decides. Without it, the match is unsure. |
| Episode numbers differ between sources | The ID of the episode wins, then the air date, then the number. Episodes without a match stay in the entry, and the packing list names them. |
| Anime seasons that are separate titles at the source | Unsure, until a map of IDs exists |
| The same game in two stores | One item. It lists both stores, and the minutes stay apart for each store. |
| The same game on two platforms | One item with two platforms, when the model permits it. Otherwise a strip: "You have this game on another platform." |
| The same movie from two services | One item. Watches on the same day are one watch. |
| Two accounts of one person at one service | Two sources. Their entries link to the same items. |

A test with real data must measure the share of each level before the build of the web part. The Letterboxd file is the hardest case, because it has no IDs.

## Pipeline

The steps are those of [the book import](import-sync.md#steps-of-a-run). The `sync` service of that design doesn't exist yet. Books and media share it.

1. The user puts a file on a page of the delivery book, or connects an account.
2. The parser makes entries with a common header (ID, title, year, people, dates, rating, lists) and a part for the medium.
3. `sync` compares them with the last run.
4. `catalog` matches in a background job, as the job for ISBNs does. A lookup of a user goes first.
5. The entries wait in a delivery crate with the name of the service as text (P-072, P-095).
6. The user moves them. Only then does the library have them (P-037).
7. A later change is a slip. A value of the user is never overwritten (P-073).

Changes against the book design:

| Topic | Change |
|---|---|
| ZIP files | The first releases of the book import reject them. Letterboxd and Trakt need them. The limits exist already in [Files](import-sync.md#files): 100 files, 50 MiB unpacked, no nested ZIP. Letterboxd writes one file for each list, so the limit of files becomes 1,000. |
| Crates | One crate for each source. Steam with 1,000 games uses the top layer of at most 40 items. |
| Dividers for Steam | "Played" and "Never started" |
| Hours | A higher number of minutes is applied at once and makes no slip, because the user doesn't type this number. |
| New episodes watched | They are applied without a slip when the series is in the room and the user changed none of these episodes. The packing list shows them. |

The last two rows add to P-073, so the stakeholder should confirm them with MQ4 and MQ5.

## Sync

| | Trakt | Steam | Simkl | Jellyfin |
|---|---|---|---|---|
| Direction | In | In | In | In |
| Sign-in | Device code: no public address | Public profile and the key of the instance | Device code | Token of the user |
| Set up by the owner | An app with a verified GitHub account | A key | An app, "free and no approval needed" | The host in the allowlist |
| Who can use it | The owner and up to 16 invited people. More need a free "Production" request. | Each user with public game details | Each user | Each user of the server |
| Check | Every 6 hours: first the times of the last changes | One time each day | When the user opens the room, at most every 30 minutes | Every hour |
| Deletions | Compare the lists | A missing game stays here | Compare the lists | Nothing |
| Webhooks | Not used | None | Not used | Not used |

**Why Trakt and not Simkl**

- The [policy of Trakt][trakt-policy] (2026-10-20) permits "a personal or self-hosted tool" and says that "background updates are welcome".
- The [rules of Simkl][simkl-rules] say: "never run unconditional background polling timers without active user interaction". A client that doesn't follow them can
  lose its key without a warning.
- Simkl also asks a tracker with another sync to offer the sync with Simkl too. When Trakt changes its rules again, Simkl is ready as the replacement.

**Facts for the Trakt connector**

- All sign-in calls go to `auth.trakt.tv`. A client secret is optional and deprecated.
- An access token lives 7 days. A refresh token works one time, as at Hardcover, so the same rule for storing it holds.
- A free Trakt account can connect two community apps. A refused connection needs a clear text on the connection card.
- An account limit gives the status 420. It is never tried again automatically.
- The app shows the notice from [Attribution](#attribution).

**What a sync never does**

1. It never writes to the service. The Simkl scope is `media:read`. Trakt documents no read-only scope in the pages of this check, so the client code has no call that writes, and a test checks this.
2. It never sends a private note, a hidden mark, or a list of friends.
3. It never makes a hidden item visible (P-075).
4. It never deletes an item because the service doesn't have it any more.
5. It never tells friends which service an item came from.

**Home network:** all connections start at the instance, so no public address is necessary.

## Export

### Format

One ZIP file for one account, for all media:

| File | Content |
|---|---|
| `manifest.json` | Name and version of the format, date, numbers, and the switches that the user selected |
| `library.json` | Everything of the user, see below |
| `schema.json` | The JSON Schema of this version, so the file explains itself in ten years |
| `covers/` | Only the pictures that the user uploaded |
| `csv/books.csv` | Columns of the Goodreads export |
| `csv/movies.csv` | Columns of the [import format of Letterboxd][lb-import] |
| `csv/series.csv`, `csv/games.csv` | Own columns. The games use the CSV format of this note. |
| `README.txt` | What is in the file, and what isn't |

`library.json` contains:

| Part | Content |
|---|---|
| Items | Medium, title, year, creators that the user typed, platform, format, and all IDs at outside sources |
| History | Reads, watches, episodes, and playthroughs with the date in its precision, the rating, and the review |
| State | Status, own statuses, opinion, minutes for each store, crossed-out lines (P-125) |
| Places | Shelves, their order, the place of each item, the wishlist cart |
| Privacy | "Hidden from friends" for each item |
| Private notes | Only with the switch (MQ10) |

It never contains: the password, sessions, friends, keys, tokens of services, entries that still wait in a crate, or borrowed data such as
descriptions, cast, and posters. The README says this.

### Rules

- The version is a number. A newer instance reads all older versions. A test keeps one file of each version forever.
- The CSV files lose data: Letterboxd takes only half stars, so 8.25 becomes 4 stars. `library.json` keeps 8.25.
- Letterboxd accepts files up to 1 MB, so the export starts a second file before this limit.
- A cell that starts with `=`, `+`, `-`, or `@` is made safe in the CSV files. JSON keeps the exact text.
- The CSV files never have private notes and hidden marks, because their purpose is another service. Hidden items are in them only when the user says so.
- The export runs in the background. The file lives 24 hours on the server, and only its account can read it.

### Existing formats

| Format | Use |
|---|---|
| Letterboxd import CSV | Matched. It takes a TMDB ID or an IMDb ID, and other tools read it too. |
| Goodreads CSV | Matched for books |
| Trakt JSON | Not matched. It has no public description as a file format. |
| JSON of other self-hosted trackers | Not matched. Each tool has its own form, and none is a standard. |

### Export, backup, and move

| | [Backup](backup.md) | Export |
|---|---|---|
| Who | The administrator | Each user |
| Scope | The complete instance with all accounts and keys | One account |
| Goal | Restore the same instance | Own the data, move, use another tool |
| Pictures | All | Own uploads only |

**Move to another instance:** the user puts the ZIP file on a page of the delivery book there. The items arrive in the crate, with one more
stamp: "Set up my shelves as before". It creates the shelves, the order, and the history in one step, only in an empty library. Friends don't move, because
a friendship belongs to an instance.

## Attribution

The room needs a world object for these texts (P-081). Proposal: a **small printed card in a brass frame at the side of the card catalog**, with the
title "Sources of this library". The user takes it and reads it. It lists only the sources that the instance uses.

| Source | Text or sign | Where |
|---|---|---|
| TMDB | "This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB." The TMDB logo, less prominent than the own name. | The card. "Prominently" is the word in the terms, so also a line on the index card of a search result. |
| TVmaze | "Data from TVmaze.com (CC BY-SA)", with a link | The card, and the back of the item with a link to the show |
| IGDB | "Game data from IGDB.com", with a link. The agreement asks for a "clear path to the source". | The card, and the back of the item |
| Trakt | "Art Library uses Trakt but is not endorsed or certified by Trakt" | The card, and the page for Trakt in the delivery book |
| Simkl | "Simkl" with a link to the page of the item | Only when Simkl is connected |
| Steam | "Steam" as text, and a note that the product isn't from Valve | The page for Steam in the delivery book |
| Wikidata | No duty (CC0). "Facts from Wikidata" is polite. | The card |

- The TMDB logo is the only logo in the room, because the terms demand it. It is a file from TMDB, so the repository needs a decision how it gets
  it: the rule "no assets from the internet" needs one exception.
- The project name appears in these texts only inside an instance. The owner types it in the registration forms of the services.

## Catalog adapters

| Adapter | Hosts | Rate of the instance |
|---|---|---|
| `TmdbSource` | `api.themoviedb.org`, `image.tmdb.org` | 4 requests per second |
| `TvmazeSource` | `api.tvmaze.com`, and its picture host | 1 request per second |
| `IgdbSource` | `id.twitch.tv`, `api.igdb.com`, `images.igdb.com` | 2 requests per second, half of the limit |
| `WikidataSource` | `www.wikidata.org`, `query.wikidata.org` | 1 request per second |

- Each adapter follows `BookSource`: search, find by ID, find many by ID, with the same error types and the same time budget.
- The search result is text only, and a picked result is stored (T-038). The list of picture hosts is constant (T-069).
- A user types a title, not an ISBN. The search needs the kind and the year as filters.
- The queue for posters is slower than the queue for data, and the items that the user shelves go first.

| Variable | Use |
|---|---|
| `CATALOG_TMDB_TOKEN` | Without it: TVmaze and Wikidata |
| `CATALOG_IGDB_CLIENT_ID`, `CATALOG_IGDB_CLIENT_SECRET` | Without them: Wikidata, no covers |
| `CATALOG_IGDB_MAX_AGE` | From 24 hours to 30 days |
| `CATALOG_TVMAZE`, `CATALOG_WIKIDATA` | `off` stops all requests to the source |
| `SYNC_TRAKT_CLIENT_ID`, `SYNC_STEAM_API_KEY`, `SYNC_SIMKL_CLIENT_ID` | Without one, its connection isn't there |

P-056 names only book sources. When the stakeholder accepts MQ1, the row needs the words "and media sources".

## Tests

- No test uses the network. The adapters get recorded answers, as in `FakeWeb.kt`. "Recorded" means written by hand in the form of the documentation, with invented titles.
- Nobody downloads the export of another person, and nobody copies test files of other projects.

| Fixture, written by hand | Cases |
|---|---|
| Letterboxd ZIP | Diary with a rewatch, a movie only in `watched.csv`, half stars, a comma and quotes in a title, HTML and a line break in a review, a list, a file in `deleted` |
| Letterboxd single files | The same content without the ZIP |
| Trakt ZIP | Movies, episodes, two watches of one episode, a time near midnight in UTC, several pages of the history |
| IMDb ratings and watchlist | All title types, an empty rating, another order of columns |
| Steam answer | A game with 0 minutes, an add-on, an unknown app ID, an empty answer of a private profile |
| Own CSV for games | Each column missing one time, a status that isn't known |
| Hostile ZIP | Path with `..`, nested ZIP, too many files, large unpacked size, two files with one name |
| Sources | Each adapter: a full answer, a missing poster, 429 with `Retry-After`, a revoked key, an unknown form |

Rules that need a test:

- No borrowed record is older than its maximum age, also after a restore and after an outage.
- An item keeps its title, year, history, and place when its borrowed record goes.
- The answer for a friend has no picture of a service and no name of a service.
- The connector for Trakt has no call that writes.
- An export into an empty library gives an equal `library.json` after the next export.
- The same file two times changes nothing.

Before the build, two real files are necessary from the stakeholder or a volunteer: one Letterboxd ZIP and one Trakt ZIP. They confirm the columns, the encoding,
and the form of a watch without a date. They never enter the repository.

## Risks

| Risk | Rating | Answer |
|---|---|---|
| IGDB says that storage ends after 24 hours | Medium | One setting. Then the covers load again each day, or the games have designed covers and own uploads. |
| A service forbids pictures or closes | High over several years | The permanent record, the designed front, a second source, and own uploads |
| TMDB calls a public instance commercial | Medium, only for P-078 | Ask TMDB before the opening. A paid instance needs a contract. |
| Trakt closes free keys again | Medium | It happened in July 2026. The ZIP file works without a key, and Simkl can replace the sync. |
| Letterboxd changes its export after the sale | Low to medium | The sale should close in the first quarter of 2027. Recommend to users to make an export now. |
| Valve ends a key or the API | Low | The terms permit it at any time. The CSV format stays. |
| The setup of three keys is too much | Medium | Everything works without keys, with fewer pictures. The guide has one page for each key. |

**Pictures.** TMDB (in its FAQ), RAWG, and TheTVDB say that they don't own the pictures. A poster or a game cover normally belongs to a studio or a publisher, so a
permission of the database isn't a permission of the owner. For a private instance, the risk seems small. For a public instance it is an open legal
question. The legal work of P-078 already has the point "rights in cover images".

**Names and logos**

| Use | Status |
|---|---|
| "PlayStation 5" or "Steam" as plain text, as a fact about an item | Normally accepted, but uncertain in detail for each country |
| Logo of a store or a console | Needs permission or strict rules. Valve permits its logo only in approved forms and never as a "primary or prominent feature". |
| Case design with the colors and the bar of a real platform | Uncertain: it can look like an official product. Avoid it. |
| Icons of age ratings | The icons of ESRB are registered trademarks. Use text such as "ESRB: Teen", not the icon. |

**Age ratings and adult titles**

- TMDB has age ratings for each country, and IGDB has them for each organization. The room shows them as text in the item, or not at all in the first version.
- Search results leave out adult titles at the start. An administrator can change this for the instance.
- An import never drops an adult title without a word. The entry arrives, and it is hidden from friends until the user changes that.
- Wrong flags exist. The user can correct each item.

## Work packages

The sizes are relative, as in the [book import](import-sync.md#delivery-plan). The names have an `M`.

| ID | Package | Depends on | Size |
|---|---|---|---|
| M1 | Permanent and borrowed records, maximum age, refresh task | The model for all media | M |
| M2 | Adapters for TMDB, TVmaze, and Wikidata, the card with the sources | M1 | L |
| M3 | Adapter for IGDB, the bridge through Wikidata | M1, answer to MQ2 | M |
| M4 | Export of an account, version 1 | The model for all media | M |
| M5 | ZIP files, parsers for Letterboxd and Trakt | M2, and S4 and S5 of the book import | M |
| M6 | IMDb file | M5 | S |
| M7 | Steam connection, dividers for played games | M3, and S6 | M |
| M8 | CSV format for games, guide for Playnite | M3 | S |
| M9 | Trakt connection | M5, and S8 | M |
| M10 | Move to another instance | M4, and S5 | M |
| M11 | Jellyfin on the home network | M9, and S12 | M |

M4 needs no outside service and no crate. It can come first, also for books alone.

## What this check couldn't verify

- The FAQ of IGDB about storage: only in a search result.
- The exact columns of the Letterboxd export, and the official export page itself: only in guides of other tools.
- The Trakt export for free accounts, its limits, and the branding page of Trakt.
- If Trakt has a scope that only reads.
- The current prices of MobyGames. A forum post with an e-mail of the service names $9.99 each month for hobby use.
- The export functions of HowLongToBeat and Infinite Backlog, and the terms of SteamGridDB, GOG, and Epic.
- If Steam returns games of a family member, and if a private profile works with the key of its owner.
- What a data request at PlayStation, Xbox, Nintendo, GOG, and Epic returns.
- The numbers of users, except for Letterboxd and the closed TV Time.
- How TMDB and IGDB see resized pictures, colors taken from a picture, and pictures that a friend sees.
- The registration forms, because nobody signed up anywhere.

## Sources

All pages were read on 2026-12-24.

| Mark | Meaning |
|---|---|
| Page | The page itself |
| Archive | A copy of the page in the Web Archive from December 2026, because the site refuses automated requests |
| Repository | A file in the public repository of the service |
| Search | Only the summary of a search result |
| Third party | Not a source of the service itself |

| Topic | URL | Read as |
|---|---|---|
| TMDB: API terms | <https://www.themoviedb.org/api-terms-of-use> | Page |
| TMDB: FAQ, limits, pictures | <https://developer.themoviedb.org/docs/faq>, <https://developer.themoviedb.org/docs/rate-limiting>, <https://developer.themoviedb.org/docs/image-basics> | Page |
| TMDB: find by ID, age ratings | <https://developer.themoviedb.org/reference/find-by-id>, <https://developer.themoviedb.org/reference/movie-release-dates> | Page |
| TVmaze: API and license | <https://www.tvmaze.com/api> | Page |
| TheTVDB: access, price | <https://www.thetvdb.com/api-information>, <https://github.com/thetvdb/v4-api>, <https://www.thetvdb.com/subscribe> | Page |
| OMDb | <https://www.omdbapi.com/> | Page |
| IMDb: datasets, export of ratings | <https://developer.imdb.com/non-commercial-datasets/>, <https://help.imdb.com/article/imdb/track-movies-tv/ratings-faq/G67Y87TFYYP6TWAV> | Page |
| Wikidata: license, access | <https://www.wikidata.org/wiki/Wikidata:Licensing>, <https://www.wikidata.org/wiki/Wikidata:Data_access> | Page |
| Wikidata: counts of IDs | <https://query.wikidata.org/> (properties P5794, P1733) | Query |
| Wikimedia: rules for the API | <https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_API_Usage_Guidelines> | Page |
| IGDB: documentation | <https://api-docs.igdb.com/> | Page |
| IGDB: FAQ and partnership | <https://www.igdb.com/api> | Search |
| IGDB: the open question about storage | <https://github.com/korri-os/korri/issues/558> | Third party |
| Twitch: developer agreement | <https://legal.twitch.com/legal/developer-agreement/> | Page |
| RAWG: plans, terms | <https://rawg.io/apidocs>, <https://rawg.io/tos_api> | Page |
| MobyGames: API | <https://www.mobygames.com/info/api/>, <https://forums.atariage.com/topic/380365-atari-sa-subsidiary-mobygames-ending-free-api-access/> | Search |
| Giant Bomb: state of the API | <https://www.giantbomb.com/api/> | Archive |
| SteamGridDB: removed pictures | <https://pcgamer.com/nintendo-dmcas-third-party-steam-image-site-users-upload-even-more-artwork-in-response> | Search |
| Letterboxd: import format | <https://letterboxd.com/about/importing-data/> | Archive |
| Letterboxd: API access | <https://letterboxd.com/api-beta/> | Archive |
| Letterboxd: export | <https://letterboxd.com/user/exportdata/> | Search |
| Letterboxd: content of the export | <https://artsvibe.app/blog/letterboxd-export/>, <https://www.mycultbox.com/guides/letterboxd-export-import> | Third party |
| Letterboxd: sale, members | <https://www.ibtimes.co.uk/new-york-times-acquires-letterboxd-330-million-1837557> (page), <https://au.variety.com/2026/digital/news/letterboxd-sales-talks-netflix-sony-paramount-38453/> (search) | Third party |
| Trakt: policy, apps, sign-in, limits, pictures | <https://github.com/trakt/trakt-api/tree/HEAD/projects/developer/src/lib/guides> | Repository |
| Trakt: two apps for free accounts, stored pictures | <https://github.com/trakt/trakt-api/discussions/943> | Page |
| Trakt: paid keys in July 2026 | <https://github.com/trakt/trakt-web/pull/3057> | Page |
| Trakt: free keys again | <https://wordpress.org/plugins/traktivity/> | Third party |
| Trakt: export file | <https://github.com/IgnisDA/ryot/blob/HEAD/apps/docs/src/importing/trakt.md> | Third party |
| Simkl: rules, limits, sign-in, sync | <https://api.simkl.org/api-rules>, <https://api.simkl.org/resources/rate-limits>, <https://api.simkl.org/authentication>, <https://api.simkl.org/guides/sync> | Page |
| TV Time: end of the service | <https://techcrunch.com/2026/07/02/popular-tv-tracking-app-tv-time-is-shutting-down-as-company-focuses-on-ai> | Third party |
| TV Time: name of the file | <https://www.tvmaze.com/blogs/63/the-tv-time-importer-is-now-available> | Search |
| Netflix: copy of the own data | <https://help.netflix.com/en/node/101917>, <https://github.com/IgnisDA/ryot/blob/HEAD/apps/docs/src/importing/netflix.md> | Page, third party |
| AniList: terms | <https://docs.anilist.co/guide/terms-of-use> | Page |
| MyAnimeList: API | <https://myanimelist.net/apiconfig/references/api/v2> | Page |
| Jellyfin, Plex: ways of another tool | <https://github.com/leepeuker/movary/tree/HEAD/docs/features> | Third party |
| Steam: API terms, keys | <https://steamcommunity.com/dev/apiterms>, <https://partner.steamgames.com/doc/webapi_overview/auth> | Page |
| Steam: owned games | <https://partner.steamgames.com/doc/webapi/IPlayerService>, <https://wiki.teamfortress.com/wiki/WebAPI/GetOwnedGames> | Page, third party |
| Steam: rules for the logo | <https://partner.steamgames.com/doc/marketing/branding> | Page |
| itch.io: API | <https://itch.io/docs/api/serverside> | Page |
| Playnite: backup, add-on | <https://api.playnite.link/docs/manual/library/backup.html>, <https://github.com/darklinkpower/PlayniteExtensionsCollection> | Page |
| GOG Galaxy: script | <https://github.com/AB1908/GOG-Galaxy-Export-Script> | Third party |
| Backloggd: roadmap | <https://backloggd.com/roadmap/> | Page |
| Grouvee: export | <https://github.com/IgnisDA/ryot/blob/HEAD/apps/docs/src/importing/grouvee.md> | Third party |
| Columns of IMDb, HowLongToBeat, TMDB files | <https://github.com/FuzzyGrim/Yamtrack/tree/HEAD/src/integrations> | Third party |
| Infinite Backlog: export | <https://www.itechguides.com/best/game-backlog-trackers/> | Search |
| PlayStation: unofficial tools | <https://www.npmjs.com/package/psn-api>, <https://pypi.org/project/PSNAWP/> | Search |
| Xbox: unofficial service | <https://xbl.io/> | Page |
| ESRB: icons | <https://www.esrb.org/ratings/ratings-guide/> | Page |

[tmdb-terms]: https://www.themoviedb.org/api-terms-of-use
[tvmaze]: https://www.tvmaze.com/api
[trakt-943]: https://github.com/trakt/trakt-api/discussions/943
[trakt-policy]: https://github.com/trakt/trakt-api/blob/HEAD/projects/developer/src/lib/guides/api-use-policy.md
[igdb-docs]: https://api-docs.igdb.com/
[twitch-dsa]: https://legal.twitch.com/legal/developer-agreement/
[steam-terms]: https://steamcommunity.com/dev/apiterms
[simkl-rules]: https://api.simkl.org/api-rules
[lb-import]: https://letterboxd.com/about/importing-data/
