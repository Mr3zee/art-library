# Outside services for films, series, and video games

Status: proposal for the exploration MG0 of the [roadmap](roadmap.md). A row with an ID of the [decision log](DECISIONS.md) is decided. All other
text is a proposal. The note uses the terms of [Import and sync from other book services](import-sync.md): source, entry, delivery crate, slip.

The pages were read on 2026-12-24. The [sources](#sources) list each URL and how it was read. **Not verified** marks a claim without a readable official
page. This note isn't legal advice.

## The answer in short

**Can the library have original covers and original spines? Yes, on each instance. The project can't deliver them itself.**

| Picture | Games | Films and series |
|---|---|---|
| Front | Easy: IGDB, with a key of the instance owner | Easy: TMDB, with a key of the instance owner |
| Original spine | Possible: an own scan, or ScreenScraper after its permission. Other collections have spines, but no clear license. | Only an own scan or an own file. No source with an API was found. |
| Logo of the platform | A part of the original spine. Alone, only itch.io publishes a logo for everyone. | Not needed |

Five facts shape the design:

1. **The picture goes from its source to the instance of the user.** The project never has it, and the public repository never contains it (P-056).
2. **No database can give the rights of a publisher.** A game cover belongs to its publisher, and a poster to its studio. The database permits only the
   use of its service.
3. **Imports of files are safe. Sign-ins with a token of the user aren't.** PlayStation and Nintendo forbid automated or undocumented access.
4. **The library never writes to a service** (P-136).
5. **The room must look good without pictures.** Borrowed pictures expire, and services close. The designed box is a normal state.

## The ladder for covers and spines

The instance uses the highest step that has a picture. A user can select another step for one item.

### Games

| Step | Source | What the user does | What the room shows | Personal instance | Public instance |
|---|---|---|---|---|---|
| 1 | Own scan or photo of the box | Uploads it | The original spine, front, back, and disc, with the original logo | On | On, after the legal work (P-078) |
| 2 | Pictures that the user has already, for example in the folders of LaunchBox or ES-DE | Selects the folder or a ZIP file | The same as step 1 | On | Off |
| 3 | ScreenScraper | Signs in with an own account there | The original spine, or the full wrap, and the disc | Off until ScreenScraper permits it. Then the user turns it on. | Off |
| 4 | IGDB | Nothing. The instance owner registers a key. | The original front. The spine has a part of the front, the name, the year, and the platform. | On with a key | Off until IGDB agrees |
| 5 | Designed box | Nothing | A box in the colors of the library, with the name, the year, and the platform | On | On |

### Films and series

| Step | Source | What the user does | What the room shows | Personal instance | Public instance |
|---|---|---|---|---|---|
| 1 | Own scan, photo, or file | Uploads it | The original art on the can, its edge, and the disc | On | On, after the legal work |
| 2 | The own Jellyfin server | Connects it | The poster, and the disc picture if the server has one | On when connected | Off |
| 3 | TMDB. TVmaze for series without a key. | Nothing. The instance owner registers a key. | The original poster. The edge of the can has a part of the poster, the name, and the year. | On with a key | TVmaze on. TMDB off until its terms are checked. |
| 4 | Designed can | Nothing | A label with the name and the year | On | On |

A film is a roll in a can (P-133), so it has no original spine. An original wrap of a DVD or Blu-ray can still give the art for the edge.

**Quality of a spine.** A spine of 14 mm, scanned at 300 dpi, is about 165 pixels wide. Samples in the LaunchBox database were from 69 × 800 to 188 × 1177
pixels. The small ones are good enough on the shelf, but not close to the eye. An own scan is the best picture.

## Sources of pictures

| Color | Meaning |
|---|---|
| 🟢 | The published terms permit it |
| 🟡 | Possible, with a condition or an open point |
| 🔴 | Don't build it without a written permission |

| Source | Front | Spine | Wrap | Disc | Quality | Who gets the picture | Terms in one line | Personal | Public |
|---|---|---|---|---|---|---|---|---|---|
| Own scan or photo | Yes | Yes | Yes | Yes | Best | The user | The rights of the publisher stay. See the [rights map](#rights-map). | 🟢 | 🟡 |
| Own picture folder | Yes | Often | Rarely | Often | As the origin | The user | The terms of the origin still hold | 🟡 | 🔴 |
| TMDB | Yes | No | No | No | High | The instance, owner's key | Non-commercial, 6 months at most, no derivatives, logo and notice | 🟢 | 🟡 |
| TVmaze | Series | No | No | No | High | The instance, no key | Pictures can stay "indefinitely" | 🟢 | 🟡 |
| IGDB | Yes | No | No | No | Medium: 528 × 748 | The instance, owner's key | Non-commercial. The time limit for storage isn't clear. | 🟡 | 🔴 |
| ScreenScraper | Yes | **Yes** | **Yes** | Yes | Not measured | The instance, user's account | Only free apps. Site content CC BY-NC-SA. Needs a developer ID. | 🟡 | 🔴 |
| LaunchBox database | Yes | **Yes** | No | Yes | Mixed | The user, by hand | No license and no public API found. Its `robots.txt` blocks the data files. | 🟡 by hand, 🔴 automatic | 🔴 |
| GameTDB: Nintendo, PS3 | Yes | In the wrap | **Yes** | Yes | High, many at 300 dpi | The user, by hand | No license found. Its `robots.txt` blocks automatic downloads. | 🟡 by hand, 🔴 automatic | 🔴 |
| MobyGames | Yes | Listed, not verified | No | Yes | Not verified | Nobody | A paid key | 🔴 | 🔴 |
| dvdcover.com | Yes | In the wrap | **Yes** | Not checked | High for members | The user, by hand | No API. Its purpose: a backup for owners of the original. | 🟡 by hand | 🔴 |
| libretro thumbnails | Yes | No | No | No | 512 wide at most | Nobody | The repository has no license | 🟡 | 🔴 |
| SteamGridDB | Yes | No | No | No | High | Nobody | Terms not readable. Nintendo had pictures removed. | 🟡 | 🔴 |
| fanart.tv | Yes | No | No | Yes | Not verified | Nobody | Terms not readable | 🟡 | 🔴 |
| Jellyfin of the user | Yes | No | No | Sometimes | As the origin | The instance, user's token | The own server. The terms of the origin still hold. | 🟢 | 🔴 |
| Steam, PlayStation, Xbox, Nintendo stores | Yes | No | No | No | High | Nobody | Personal use of their service only. No permission for another app found. | 🔴 | 🔴 |

"By hand" means that the user downloads a file and uploads it. The library has no link and no button for this. "Nobody" means that the first version doesn't use the
source.

**Does the user's own account help with the rights?** Partly:

- It helps with the terms: each user accepts them, and nobody shares a key.
- It keeps the project out: the project makes no copies.
- It doesn't give a right to show the picture to other people.
- At PlayStation, Xbox, and Nintendo it makes the terms stricter, because a break of the terms can cost the user the account.

## Platform logos

The stakeholder decided: real pieces get the original logos, as fair use under the terms of the owners. The table shows which owners really have such terms.

| Logo | What the owner publishes | Fits the decision? | Official file |
|---|---|---|---|
| itch.io | A press kit "to help press & everyone else use our brand" | 🟢 Yes | Yes, a ZIP file with SVG and PNG |
| Steam | "The Steam logo indicates that a game is available and runs on Steam", but also "you must receive a separate license from Valve". The Web API terms give a license for a page with Steam data. | 🟡 Only beside data from the Web API | Yes, with the guideline |
| Epic Games | Personal, non-commercial fan apps can use the marks to talk about the products of Epic, with a fixed notice | 🟡 Probably, for a free personal instance | Not verified |
| GOG | No public guideline found | 🟡 Unknown | Not verified |
| PlayStation | No guideline for other apps found. The website terms forbid to display or distribute the content, and to use the logos in links without "prior written consent". | 🔴 No. Needs an agreement. | None for the public found |
| Xbox, Windows | "Our logos, app and product icons [...] can never be used without an express license" | 🔴 No. The name as text is permitted. | None without a license |
| Nintendo | "Our policy is to decline use of our trademarks and copyrights" | 🔴 No | None for the public. The press site needs an account. |

**What this means:** for PlayStation, Xbox, and Nintendo, "fair use under their terms" isn't correct. Their terms don't permit the logo. An argument for the logo can
come only from trademark law, which permits to name a product in an honest way:

- United States: "nominative fair use". It protects the name better than the logo.
- European Union: Article 14 of the trademark regulation. The Court of Justice read it narrowly for an emblem in 2024 (Audi, C-334/22).

This is an argument for a court, not a permission. The risk is small for a private instance, larger for the public repository, and largest for a public instance.

**How the logo files get to an instance:**

| Way | What the owners say about it | Cost |
|---|---|---|
| A. Files in the public repository | Only the press kit of itch.io is meant for everyone, and it has no text about redistribution. Microsoft, Nintendo, and Sony give no permission. The AGPL can't cover the files. | Each clone distributes them. An owner can ask the host to remove the repository. |
| B. The administrator adds a logo file (recommended) | The project distributes nothing. The administrator follows the terms of the owner. | One more step at the setup. Until then the room shows the name as text. |
| C. The logo is a part of an original scan (recommended, together with B) | The same rights as for the box art | Only items with a scan have it |
| D. The instance downloads the file from the owner | Possible only for itch.io and Steam. itch.io forbids links to its files, so the instance must store a copy. | Little gain: two logos |

**Care for each logo:**

- Show it only on the item that it describes, smaller than the name of the item.
- Don't change its shape or color, and don't put effects on it. Leave free space around it.
- Never use it in the name, the icon, the sign, or the advertising of the library.
- Put this line on the card "Sources of this library": "This library isn't affiliated with or endorsed by the owners of these trademarks."

## Imports

| Service | What exists | Data | First version | Color |
|---|---|---|---|---|
| Letterboxd | Official ZIP file | Diary, ratings, lists | Yes | 🟢 |
| Trakt | Official API, and a ZIP file | History, episodes, ratings | Yes, file and sync | 🟢 |
| **IMDb** | Official CSV files for ratings, the watchlist, and lists | IMDb ID, rating 1 to 10, day of the rating. No day of watching. | Yes, the CSV files | 🟢 |
| **Kinopoisk** | No official export of ratings found, and no official API. Its terms forbid programs that collect data. Tools of users make a CSV file in the user's own browser. | Kinopoisk ID, Russian and original title, year, rating 1 to 10, time of the rating | Yes, but only a CSV file that the user brings. The library never contacts Kinopoisk. | 🟡 |
| Steam | Official API | Games, minutes | Yes | 🟢 |
| Playnite | A program on the user's PC (Windows) that joins the stores | Games, platforms, minutes, last played | Yes, a CSV file. **The best way for consoles.** | 🟢 |
| **PlayStation** | Official data request: an Excel file. Unofficial tools use a sign-in cookie. | By a third party, the file can have the sheet "Gameplay Detail". The tools give games, minutes, and dates for PS4 and PS5. | Through Playnite. The Excel file after a real one was seen. | 🟢 Playnite, 🟡 file, 🔴 cookie |
| **Xbox** | A data export of Microsoft. Its game content isn't verified. The official APIs are for makers of games. | Unofficial tools give games, minutes, and the last day | Through Playnite | 🟢 Playnite, 🟡 file, 🔴 token |
| **Nintendo** | A data portal for users in the EU, in JSON, with "device usage". The console and the apps show play time, but have no export. | If the JSON names games: not verified. The Playnite add-on gives digital games without hours. | Through Playnite, or by hand | 🟡 Playnite, 🟡 file, 🔴 token |

**A connection with the user's own token** isn't in the first version for any console:

| Service | Reason |
|---|---|
| PlayStation | The terms forbid "automated methods, such as bots or scripts [...] in connection with your Account". The cookie is "equivalent to your password". |
| Xbox | The interfaces aren't documented for other apps. A client needs an own Azure registration. |
| Nintendo | The app agreement forbids reverse engineering. The tool authors warn about the loss of the account. |

If the stakeholder wants it later, it must be a separate choice of the user, off at the start, with a text that names the risk for the account.

The Playnite add-ons use the same unofficial interfaces. The difference: the user selects this program, the sign-in stays on the user's PC, and the library gets only a file.

## Rights map

**This page isn't legal advice.** It shows positions, not a verdict. A lawyer must answer the questions at its end before a public instance opens (P-078).

| Topic | United States | European Union |
|---|---|---|
| Copy for the own use | No general private-copy rule for pictures. The question is fair use. | A country can permit private copies of a natural person (Directive 2001/29, Article 5(2)(b)). Germany does (§ 53 UrhG), but not from a source that is obviously illegal. |
| Small pictures as a reference | Fair use, four factors. Small search pictures were fair use in Kelly v. Arriba. The case doesn't cover a full scan. | No general fair use. A quotation needs a purpose such as criticism or review. Decoration is probably not enough. |
| Friends see the picture | "Publicly" means more than "a normal circle of a family and its social acquaintances" | "Public" means an indeterminate and fairly large number of people. A private copy in Germany can't be communicated to the public. **No ruling about a small circle of selected friends was found.** |
| A copy of a picture that is free on the web | Fair use again | A new publication on another site needs a permission (Renckhoff, C-161/17) |
| Platform names and logos | The name: normally accepted. The logo: weaker. | Honest use to name the product. An emblem: narrow. |

**How other programs do it:** the picture goes from the source to the user's own machine. This is so for Jellyfin, Kodi, Playnite, LaunchBox, Steam ROM Manager, and the scrapers for
EmulationStation. The user has the account or the key, and the project has no pictures. This is common practice, not proof that it is legal.

**What changes for a public instance:**

- The operator stores the pictures of other people and shows them. The private-copy rule doesn't fit an operator.
- "Personal use" and "non-commercial" become doubtful. A paid or sponsored instance breaks several terms.
- The operator needs a contact for complaints and a process to remove pictures.

**What the public repository can contain:** own drawings, own marks, names as text, and code for sources. **Never:** covers, spines, wraps, screenshots with real covers, or logos
without a permission. The demo and the tests use invented titles with own art.

**Questions for the lawyer of P-078**

1. Is a visit of selected friends a communication to the public? Does the number of friends matter?
2. Can a user store a scan of the box of an own game, and of a game that the user doesn't own?
3. Who is responsible for uploads on the public instance, and which process to remove pictures is necessary?
4. Is a part of a poster on a spine a change of the work, or a derivative under the terms of TMDB?
5. Can the public instance show logos of PlayStation, Xbox, and Nintendo on scans? And as separate files?
6. Can the project publish code that talks to an unofficial interface?
7. Which services count the public instance as commercial?

## Questions for the stakeholder

The work uses the default until the stakeholder answers.

| ID | Question | Default | The alternative, and its cost |
|---|---|---|---|
| MQ13 | How do logos of platforms get to an instance? | The administrator adds the files, and original scans contain them. Without a file: the name as text. | In the repository: the logo is there at once, but Microsoft and Nintendo refuse this, and the repository can be blocked. |
| MQ14 | Do we ask PlayStation, Xbox, Nintendo, Valve, and GOG for a permission? | Yes, before the public instance, as a part of P-078 | Never: less work, but the public instance then has names as text. |
| MQ15 | Which way to original spines comes first? | Upload of an own scan, with a tool that cuts the wrap into back, spine, and front | ScreenScraper first: many spines without work for the user, but the library must wait for its permission. |
| MQ16 | Do we ask ScreenScraper for a permission, and for a developer ID for each instance owner? | Yes, now | No: only own scans give spines. One shared ID of the project is against P-056. |
| MQ17 | Do we ask LaunchBox and GameTDB for a written permission? | Yes, now, together with IGDB (storage of covers) | No: users can only bring files by hand. |
| MQ18 | Can the spine show a part of a front from TMDB or IGDB? | Yes on a personal instance. The room shows a part of the stored file and makes no new file. Ask both services. | No: a spine without a scan has only colors, against P-133. |
| MQ19 | What picture does a friend see during a visit? | An upload of the owner: yes, during the visit. A picture from a service: the friend's own instance gets it, or shows the designed box. | Send all pictures: nicer visits, but it gives a service's content to others, against the strict reading of IGDB. |
| MQ20 | When a friend copies a film or a game, does the owner's picture go with it (P-091)? | No, only the text and the IDs. For books, P-091 stays. | Yes, as for books: complete copies, but art of a publisher moves from person to person. |
| MQ21 | How do console games arrive first? | A CSV file from Playnite. The data files of Sony, Microsoft, and Nintendo follow after a real file was seen. | A connection with the user's token: also for people without Windows, but it breaks terms and can cost the user the account. |
| MQ22 | How far does the import from Kinopoisk go? | A CSV file that the user brings. The guide says that such tools are not official. | An unofficial API or an own browser script: easier, but against the terms, and it can stop on any day. |
| MQ23 | Who can give a real data file of PlayStation, Xbox, Nintendo, IMDb, and Kinopoisk for a check? | The stakeholder or a volunteer. The file never enters the repository. | Nobody: the importers for the data files aren't built. |
| MQ24 | Can the instance get pictures without a question to each user? | The administrator decides for TMDB, TVmaze, and IGDB. A source with an account of the user starts only when the user connects it. | Ask each user: clearer, but the room of a new user is without pictures. |

The defaults of the first round are in [Standing defaults](#standing-defaults). They need no new answer.

## Details for builders

The rules of [import-sync.md](import-sync.md) hold here, unless this note says otherwise.

## Standing defaults

| ID | Question | Default |
|---|---|---|
| MQ1 | Source for films and series | TMDB with a key of each instance owner. Without a key: TVmaze and Wikidata. |
| MQ2 | Time that an instance keeps data of IGDB | 30 days, then a refresh. Ask IGDB (`partner@igdb.com`). No public instance before the answer. |
| MQ3 | First imports for films | Letterboxd, then Trakt, then IMDb, then Kinopoisk |
| MQ4 | First sync | Trakt, one way into the instance, every 6 hours |
| MQ5 | First import for games | Steam, then the CSV format that also takes Playnite files |
| MQ6 | Steam games that the user never started | They wait in the crate behind their own divider |
| MQ7 | Game with played hours | It arrives without a status |
| MQ8 | Rating without a watch date | A watch without a date (as P-069). The day of the rating is never a watch date. |
| MQ9 | Poster of a service for a friend | Replaced by MQ19 |
| MQ10 | Private notes in the export | Yes in the JSON file, with a switch. Never in the CSV files. |
| MQ11 | Logos of platforms | Decided: the original logos. MQ13 has the way. |
| MQ12 | Writing to a service | Decided: never (P-136) |

## Services for data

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
| Kinopoisk | Movies, series | Only through tools of users | No | 🟡 file | See [Kinopoisk](#kinopoisk) |
| Playnite | Games | Yes, with an add-on | No | 🟢 file | Local program that joins many stores, also consoles |
| Backloggd | Games | No | No | 🔴 | The export is an open wish on its roadmap |
| GOG, Epic | Games | Not verified | No | 🔴 | No official way for the own library found |
| PlayStation, Xbox, Nintendo | Games | A data request. The content isn't verified. | No | 🟡 file, 🔴 token | See [Consoles](#consoles) |

The table [More services](#more-services) has the colors of the smaller ones.

**What covers most users:** Letterboxd, Trakt, and IMDb for movies and series, and Steam plus one CSV format for games. This is an estimate.
Only Letterboxd has a current number of members: "more than 30 million" in June 2026.

## More services

The colors have the meaning of [Services for data](#services-for-data).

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
- They forbid use "in connection with" machine learning.
- They also forbid to "Make derivatives of the TMDB APIs or TMDB Content". Uncertain: is a smaller copy of a poster, or a part of a poster on a spine, a derivative? The terms don't answer this.
  A smaller copy is normal for each app. The risk is low for a private instance. The legal work for a public instance must check it (P-078, MQ18).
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

## Picture sources in detail

### Kinds of pictures

| Kind here | ScreenScraper | LaunchBox | GameTDB | Jellyfin |
|---|---|---|---|---|
| `front` | `box-2D` | Box - Front | `cover`, `coverM`, `coverHQ` | `Primary`, `Box` |
| `back` | `box-2D-back` | Box - Back | `back` | `BoxRear` |
| `spine` | `box-2D-side` | Box - Spine | Cut from the wrap | None |
| `wrap` | `box-texture` | None | `coverfull`, `coverfullHQ` | None |
| `media` (disc, cartridge) | `support-2D`, `support-texture` | Disc, Cart - Front | `disc`, `label` | `Disc` |

Each picture has: the kind, the region, the origin (`upload`, `folder`, or the name of the source), the time of the download, the end date, and the ID of the user who brought it.

- **Region:** a box has another spine in each region. The order is: the region of the item, the region of the user, any region. The user can change it.
- **Selection of a spine:** `spine`, then the spine part of `wrap`, then a part of `front` with drawn text, then the designed spine.
- An original spine contains the name and the logo already. The room draws only the year sticker over it, never a second name.
- **Colors:** the room calculates the colors of the box one time from an upload. For a borrowed picture, the colors go with the borrowed record.
  The designed box then takes its colors from the kind, the platform, and the title.

**Rules for the room**

- 500 pixels are enough for a front of about 400 pixels. The catalog has the sizes `small`, `medium`, and `large`.
- A spine needs its full height. Store it at up to 2,000 pixels in height, and make a smaller form for the shelf.
- P-119 holds for a late or changed picture: the front changes when the user takes the item, or opens the room again.

### Own uploads

- Input: one file for each kind, or one wrap. For a wrap, the user moves two lines to the edges of the spine.
- The wrap of a case has the back at the left, the spine in the middle, and the front at the right. A Japanese box can have another order, so the user can swap the sides.
- Recommend 300 dpi in the help text. Accept JPEG, PNG, and WebP, with the limits of cover uploads for books.
- Remove the metadata of the photo, because it can contain the place.
- An upload never expires. It is in the backup and in the export.

### Picture folders

The user selects a folder in the browser, or a ZIP file. The files go to the own instance only.

| Program | What is known | Open |
|---|---|---|
| LaunchBox | It loads pictures to a local `Images` folder, with one folder for each type | The exact names need a real folder |
| ES-DE | It keeps pictures below `downloaded_media`, one folder for each system | The names of the folders for spines and wraps |

The matching uses the file name and the platform. An unsure match goes to the crate, as for an import.

### ScreenScraper

| Topic | Fact |
|---|---|
| Access | Each call needs the ID and password of the developer, and can have the account of the user. The team gives the developer ID after the software is presented in its forum. |
| Terms | The API is only for "entirely free" applications (translated from French). Other uses need a permission. The site puts its content under CC BY-NC-SA 4.0. |
| Rights | The license can't include rights that the publishers have |
| Limits | By account, for each minute and each day. More for users who contribute. The numbers weren't verified. |
| State | API version 2 is a beta. RomM, ES-DE, and Skyscraper use it. |
| Options | `maxwidth`, `maxheight`, `outputformat`, a region for each picture |

**The conflict with P-056:** the usual form is one developer ID in the program. A shared secret in an open-source repository isn't possible here. So each instance owner needs an
own ID, or ScreenScraper must permit another way. This is the content of the question in MQ16.

### LaunchBox and GameTDB

- Neither site has a published license for the pictures. The legal page of GameTDB says only that the marks belong to their owners.
- LaunchBox accepts one spine for each standard case, and prefers the scan of a real box. In 2016 its developer called the data free for other applications. This was seen only in
  a search result, so it isn't a permission.
- The `robots.txt` of LaunchBox blocks its ZIP files and its search. The one of GameTDB blocks the download page and asks for 30 seconds between requests.
- An adapter needs a written permission first (MQ17).

### Not checked or not readable

The Cover Project, MobyGames, and fanart.tv refuse automated requests. SteamGridDB shows its terms only with JavaScript. Redump, No-Intro, and the
collections of the Internet Archive weren't checked.

## Rules for logos

| Owner | Rules in its text |
|---|---|
| Valve | Only approved artwork. Not the primary or prominent element. Alone, not combined with other words or graphics. Free space as wide as the crank of the logo. At least 50 pixels. Black on light, white on dark. The ® mark. A fixed attribution line with the year. |
| itch.io | No links to its files. No distortion, no effects, the same ratio of the sides. The color with the best contrast. The name in lowercase. |
| Epic Games | No change of colors or design. Not for the identity or the promotion of the own product. The fixed notice below. Epic can end the permission. |
| Microsoft | Names only as text: not changed, less prominent than the own brand, as an adjective, with the trademark footnote |

Fixed texts:

- Epic: "Portions of the materials used are trademarks and/or copyrighted works of Epic Games, Inc. All rights reserved by Epic. This material is not official and is not endorsed by Epic."
- Valve: "©2026 Valve Corporation. Steam and the Steam logo are trademarks and/or registered trademarks of Valve Corporation in the U.S. and/or other countries."
- Microsoft, for its names as text: "[names] are trademarks of the Microsoft group of companies."

**How the room does it**

- The instance has one place for each platform: an SVG or PNG file from the administrator, with a light and a dark form. The repository has only a README that names the official pages.
- Clean an SVG before use: no scripts, no outside links. Convert it to a texture on the server or in the browser of the administrator.
- The Valve rule "alone" doesn't fit a logo on a picture. So a logo stands on a plain field of the spine, not on the cover art.
- The Steam logo marks the store. It doesn't mark the platform PC. The Windows logo needs a license, so a PC game has the text "PC".
- When no file exists, the spine shows the short name as text, for example "PS5" or "Switch".
- The icon collection Simple Icons removed the logos of Nintendo. Its list has no Xbox logo. It has PlayStation, Steam, GOG, Epic Games, and itch.io, but its license doesn't cover the
  trademarks. It isn't a permission.

## What leaves the instance

Each service sees the internet address of the instance and the time. This table is the source for the privacy page.

| Action | Who gets a request | What it learns |
|---|---|---|
| Import of a file | Nobody | Nothing. The matching afterwards is the next row. |
| Matching, search | TMDB, TVmaze, IGDB, Wikidata | The titles or IDs that the instance looks for, and the key of the owner. No user name. |
| Load a picture | The picture host of the source | Which picture |
| ScreenScraper | ScreenScraper | The titles, and the account of the user |
| Sync | Trakt, Steam, Simkl | The account, and how often the instance asks |
| Jellyfin | The own server | Nothing leaves the home network |
| Visit of a friend | The friend's instance asks its own sources | The titles that it needs for the visit |
| Upload, own folder | Nobody | Nothing |

- The browser never loads a picture from a service. The instance loads it, so a service never sees the address of a user or a friend.
- The last but one row is a cost of MQ19: the sources of the friend learn titles from the library of the owner. An administrator can turn off the requests for visits. The visit then shows designed boxes.

## What friends get

| Data | Friend sees it? | Rule |
|---|---|---|
| Hours played, episodes seen, stores | Yes, under the existing switches | P-135 |
| Service that an item was imported from | No | A store of a game isn't the name of an import |
| Private note, hidden item | No | P-075 |
| Picture from a service | Its own copy, or the designed box | MQ19 |
| Upload of the owner | During the visit, not stored for longer than the visit | MQ19 |
| Copy of an item | Text and IDs, no picture | MQ20 |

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
| ScreenScraper | 180 days, as no limit was found | On request of the user | Ask with MQ16 |
| Jellyfin | While the connection exists | On a change | |
| Upload, own folder | None | Never | |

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

| Topic | Fact |
|---|---|
| Way | Ratings, watchlist, or a list → the "Export" icon at the top right. The result is a CSV file. |
| Columns of the ratings | `Const`, `Your Rating`, `Date Rated`, `Title`, `Original Title`, `Title Type`, `Year`, and others. They come from the test data and the documentation of open-source tools. |
| Title types | Movie, TV Series, TV Mini Series, TV Episode, TV Movie, TV Special, Short, Video, Video Game, Music Video, Podcast Series, Podcast Episode |
| Rating | 1 to 10, whole numbers |
| Missing | The day of watching, and a second watch |
| API | Only with a paid contract |
| Datasets | Free daily TSV files for "personal and non-commercial use", with local copies permitted: titles, regional titles, people, episodes, average ratings. No pictures. |

- `Const` is the IMDb ID, so the match is sure.
- `Date Rated` isn't a watch date (MQ8). On the watchlist, `Created` isn't a watch date either.
- A video game in the ratings goes to the games, with its title and year. Music videos and podcasts are left out, and the packing list shows their number.
- The importer finds the columns by their name, not by their place.
- IMDb forbids robots and scraping, so a URL of a public list isn't an import.

### Kinopoisk

| Topic | Fact |
|---|---|
| Official export of ratings | None found. An article on Habr describes an old Excel button. |
| Data archive of Yandex ID | The user can order an archive for each service. It takes up to 30 days, and is a 7-Zip file with a password. If it has the ratings of Kinopoisk: **not verified**. |
| Official API | None found |
| Terms | No programs that collect information or copy the database. A user can copy information that this user placed there. |
| Rating | 1 to 10, whole numbers |

**Unofficial ways**

| Way | Fact | Decision |
|---|---|---|
| Browser tools of users: `kinopoisk-ratings-export`, `MovieRatingSync`, `kinopoisk-toolkit` | They read the own rating pages in the user's browser and write a CSV file. The first reads pages that the user saved. | Accept the file. Don't include or recommend a tool. |
| `poiskkino.dev` (before: `kinopoisk.dev`), `kinopoiskapiunofficial.tech` | Services of third parties with a copy of the data. Free: 200 and 500 requests each day. | No. The data has no permission, and the service can stop on any day. |

- **Matching:** Kinopoisk ID → Wikidata property P2603 → IMDb or TMDB. A count on 2026-12-24: 254,555 items have a Kinopoisk ID, and 99.7 percent of these have an IMDb ID.
  199,894 have a TMDB ID of a film, and 26,475 one of a series. This is no measure for the share of all Kinopoisk titles.
- Without an ID: the original title and the year, then the Russian title and the year.
- The Russian title stays as a name of the item when it is the user's language.
- The time of the rating isn't a watch date (MQ8).
- Encodings: UTF-8 and Windows-1251, with a comma or a semicolon between the cells.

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

- Playnite is a local program for Windows with the MIT license. Its official add-ons read Steam, GOG, Epic, Xbox, itch.io, Amazon, Battle.net, Rockstar, and Ubisoft. Community
  add-ons read [PlayStation and Nintendo](#consoles).
- Its own backup is for Playnite only. The add-on "Library Exporter Advanced" writes a CSV file, and the user selects the columns. "Playnite Library Exporter" writes JSON and CSV files, also automatically.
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

**Official ways**

| | PlayStation | Xbox | Nintendo |
|---|---|---|---|
| Request | Account Management → Privacy Settings → Data Access Requests | The privacy dashboard of Microsoft, or a request | A privacy request, or the Nintendo Data Portal in the EU |
| Time | A second e-mail within 7 days. The file is there for 7 days. | Not verified | Privacy request: 45 days. Portal: not verified. |
| Format | Excel | Not verified | Portal: JSON |
| Content | Not named by Sony. A third party reports the sheet "Gameplay Detail" with sessions, after a request for "Game sessions and times", in 4 to 8 weeks, with gaps. | Games and hours: not verified | "Device usage". Games and hours: not verified. |
| EU Data Act | An own form. JSON, CSV, or TSV. Play time isn't named. | No page found | The portal above |

**Unofficial ways with the token of the user** (not in the first version)

| | PlayStation | Xbox | Nintendo |
|---|---|---|---|
| Tools | `psn-api`, PSNAWP | `xbox-webapi-python`, OpenXBL | `nxapi` |
| Sign-in | The cookie `npsso` of the website | An own Azure application, or the central service OpenXBL | A session token of the app |
| Data | Games of PS4 and PS5 with minutes, number of starts, first and last day. Trophies for older consoles. | Games, minutes, last day | Daily records of the Parental Controls app, play activity |
| Terms | No automated methods (10.7). The account can be suspended (12.2). | Interfaces for makers of games | No reverse engineering |
| Risk that the authors name | Excessive use can lead to a ban | Not named | The loss of the account is possible |
| Outside party | None | OpenXBL is a central service, against P-056 | Some functions send a token to a server of a third party |

**Playnite as the bridge**

| Platform | Add-on | Games | Hours | Last played |
|---|---|---|---|---|
| Xbox | Official collection | Yes | Yes | Yes |
| PlayStation | Community (Xenor) | PS4 and PS5, older ones through trophies | PS4 and PS5 | PS4 and PS5 |
| Nintendo | Community (Xenor) | Digital games from the list of virtual game cards | No | No |
| Nintendo | Community, through a profile at Exophase | Yes | Yes | Not checked |

**Mapping of console data**

| Fact | Here |
|---|---|
| Title and platform | An item with one holding on this platform |
| "PS4" and "PS5" of one game | One item with two holdings |
| Digital or disc | Digital when the source names a digital purchase. Otherwise unknown, never a guess. |
| Minutes, or a sum of sessions | Minutes played |
| First day of play | The start date, only as a suggestion on the slip |
| Last day of play | Not a date of the end |
| Number of starts, trophies, achievements | Not imported |
| Sessions of video apps | Left out. The PlayStation file has them too. |

The IDs of the consoles aren't in a public list. The matching uses the title and the platform, so most matches are "likely", not "sure".

**No tool on a console player's side?** A person without Windows types the games, or uses the CSV format of this note. The file importers for PlayStation, Xbox, and Nintendo
need one real file each (MQ23).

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
| IMDb, Kinopoisk, Trakt, Simkl, MyAnimeList | 1 to 10, whole | Same value. 0 means no rating. | 8 → 8 |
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
| Minutes played | A number for each store. The item shows the sum. It isn't a playthrough. Friends see it (P-135). |
| Watched episode | A watch of this episode, with its date. Friends see it (P-135). |
| Achievements, price, purchase date | Not imported in the first version |

- **Series:** the entry in the crate is the series, never one box for each episode. The episodes travel inside the entry.
- A series is "watched" only when the source says so, or when all released episodes are watched. A new season never removes the status.
- A rating of an episode or a season needs a place in the model. Without one, the packing list shows the number of such ratings.
- The exploration of the model decides if a season is an item of its own. The import works with both answers, because the entry keeps the episodes.

## Matching

The first step with a result wins:

1. The source knows the entry already.
2. An ID that the catalog has: TMDB, IMDb, TheTVDB, TVmaze, IGDB, Steam app ID.
3. An ID through Wikidata, for example Steam to IGDB, or Kinopoisk to IMDb.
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

The last two rows add to P-073. They belong to the defaults MQ4 and MQ5.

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

**The library never writes to a service (P-136)**

| Service | Can the access be limited to reading? |
|---|---|
| Simkl | Yes, the scope `media:read` |
| Steam | The key is used only for calls that read |
| Trakt | No such scope found in its documentation |
| Jellyfin, Plex | No such token found in the pages of this check |
| TMDB, IGDB, TVmaze, Wikidata | The catalog uses no account of a user |

Without a limit at the service, the client code has no call that writes, and a test checks this. The adapter permits only listed paths and methods.

**What a sync never does**

1. It never writes to the service.
2. It never sends a private note, a hidden mark, or a list of friends.
3. It never makes a hidden item visible (P-075).
4. It never deletes an item because the service doesn't have it any more.
5. It never shows friends which service an item came from. The stores of a game are visible (P-135).

**Home network:** all connections start at the instance, so no public address is necessary.

## Export

### Format

One ZIP file for one account, for all media:

| File | Content |
|---|---|
| `manifest.json` | Name and version of the format, date, numbers, and the switches that the user selected |
| `library.json` | Everything of the user, see below |
| `schema.json` | The JSON Schema of this version, so the file explains itself in ten years |
| `covers/` | Only the pictures that the user uploaded, also spines, wraps, and discs |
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
| ScreenScraper | "ScreenScraper", with a link and the license CC BY-NC-SA 4.0 | The card, and the back of the item |
| Owners of trademarks | The line and the fixed texts of [Rules for logos](#rules-for-logos) | The card |

- The terms of TMDB demand its logo. TMDB offers the file on its page for logos. The rule "no assets from the internet" needs one exception for it, or the administrator adds the file as for a platform.
- The project name appears in these texts only inside an instance. The owner types it in the registration forms of the services.

## Catalog adapters

| Adapter | Hosts | Rate of the instance |
|---|---|---|
| `TmdbSource` | `api.themoviedb.org`, `image.tmdb.org` | 4 requests per second |
| `TvmazeSource` | `api.tvmaze.com`, and its picture host | 1 request per second |
| `IgdbSource` | `id.twitch.tv`, `api.igdb.com`, `images.igdb.com` | 2 requests per second, half of the limit |
| `WikidataSource` | `www.wikidata.org`, `query.wikidata.org` | 1 request per second |
| `ScreenScraperSource`, after MQ16 | `api.screenscraper.fr` | By the limit of the account |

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
| Kinopoisk CSV | Windows-1251, a semicolon, a Russian title without an original title, an ID that Wikidata doesn't know |
| Playnite CSV with consoles | One game on PS4 and PS5, a Nintendo game without hours |
| Pictures | A wrap with moved lines, a wrap with swapped sides, an SVG logo with a script, a photo with a place in its metadata |
| Hostile ZIP | Path with `..`, nested ZIP, too many files, large unpacked size, two files with one name |
| Sources | Each adapter: a full answer, a missing poster, 429 with `Retry-After`, a revoked key, an unknown form |

Rules that need a test:

- No borrowed record is older than its maximum age, also after a restore and after an outage.
- An item keeps its title, year, history, and place when its borrowed record goes.
- The answer for a friend has no picture of a service and no name of an import service.
- No connector has a call that writes.
- The answer for the copy of an item has no picture (MQ20).
- A build of the repository contains no file of a platform logo.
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
| ScreenScraper refuses, or permits only one shared ID | Medium | Own scans and own folders stay |
| A publisher or a platform asks to remove a logo or a cover | Low for a private instance, medium for a public one | Nothing is in the repository. The administrator removes one file. |
| An add-on of Playnite stops | High over several years | The CSV format takes files of any program |
| Valve ends a key or the API | Low | The terms permit it at any time. The CSV format stays. |
| The setup of three keys is too much | Medium | Everything works without keys, with fewer pictures. The guide has one page for each key. |

**Pictures.** TMDB (in its FAQ), RAWG, and TheTVDB say that they don't own the pictures. A poster or a game cover normally belongs to a studio or a publisher, so a
permission of the database isn't a permission of the owner. For a private instance, the risk seems small. For a public instance it is an open legal
question. The legal work of P-078 already has the point "rights in cover images".

**Names and logos**

| Use | Status |
|---|---|
| "PlayStation 5" or "Steam" as plain text, as a fact about an item | Normally accepted, but uncertain in detail for each country |
| Logo of a store or a console | See [Platform logos](#platform-logos) |
| Case design with the colors and the bar of a real platform | P-133 wants original boxes. Uncertain for a drawn box: it can look like an official product. The scan of a real box is the box itself. Add this to the questions for the lawyer. |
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
| M6 | IMDb files, CSV files from Kinopoisk tools | M5 | S |
| M7 | Steam connection, dividers for played games | M3, and S6 | M |
| M8 | CSV format for games, guide for Playnite with consoles | M3 | S |
| M9 | Trakt connection | M5, and S8 | M |
| M10 | Move to another instance | M4, and S5 | M |
| M11 | Jellyfin on the home network | M9, and S12 | M |
| M12 | Upload of wrap, spine, and disc, with the tool that cuts the wrap | M1 | M |
| M13 | Place for platform logos, trademark texts | M12 | S |
| M14 | Import of a picture folder | M12 | M |
| M15 | ScreenScraper | M12, answer to MQ16 | M |
| M16 | Data files of PlayStation, Xbox, and Nintendo | M8, real files (MQ23) | M |

M4 needs no outside service and no crate. It can come first, also for books alone.

## What this check couldn't verify

- The FAQ of IGDB about storage: only in a search result.
- The exact columns of the Letterboxd export, and the official export page itself: only in guides of other tools.
- The Trakt export for free accounts, its limits, and the branding page of Trakt.
- If Trakt has a scope that only reads.
- The current prices of MobyGames. A forum post with an e-mail of the service names $9.99 each month for hobby use.
- The export functions of HowLongToBeat and Infinite Backlog, and the terms of SteamGridDB, GOG, and Epic.
- If Steam returns games of a family member, and if a private profile works with the key of its owner.
- What a data request at PlayStation, Xbox, Nintendo, Yandex, GOG, and Epic returns. No real file was opened.
- The terms of The Cover Project, MobyGames, fanart.tv, SteamGridDB, and GOG.
- A license for the pictures of LaunchBox and GameTDB.
- The limits of ScreenScraper, and if it gives a developer ID to each instance owner.
- How many games have a spine at each source. Only single samples were seen.
- The logo rules of PlayStation, Nintendo, and GOG for other apps: no public text was found. A text for partners can exist.
- A ruling about pictures in a small circle of selected friends.
- The numbers of users, except for Letterboxd and the closed TV Time.
- How TMDB and IGDB see resized pictures, colors taken from a picture, and pictures that a friend sees.
- The registration forms, because nobody signed up anywhere.

## Sources

All pages were read on 2026-12-24. The sites of LaunchBox and GameTDB don't permit AI readers in their `robots.txt`. After this was seen, no more pages of them were read.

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
| Games: LaunchBox, types and rules of pictures | <https://feedback.launchbox-app.com/help/articles/3748363-image-standards-and-requirements>, <https://feedback.launchbox-app.com/help/articles/7250866-moderation-guidelines-reference> | Page |
| Games: LaunchBox, sample, use by the program, robots.txt | <https://gamesdb.launchbox-app.com/games/details/41820-r-type>, <https://feedback.launchbox-app.com/help/articles/7997304-using-games-database-media-in-launchbox>, <https://gamesdb.launchbox-app.com/robots.txt> | Page |
| Games: LaunchBox, statement about free data | <https://forums.launchbox-app.com/topic/54163-is-there-a-public-way-to-get-images-from-the-launchbox-games-database/> | Search |
| Games: ScreenScraper, API and rules | <https://www.screenscraper.fr/webapi2.php>, <https://www.screenscraper.fr/faq.php> | Page |
| Games: RomM, use of ScreenScraper | <https://docs.romm.app/5.0.0/getting-started/metadata-providers/> | Third party |
| Games: GameTDB | <https://www.gametdb.com/Main/FAQ>, <https://www.gametdb.com/Main/Legal>, <https://www.gametdb.com/Switch/Downloads>, <https://www.gametdb.com/PS3/Downloads>, <https://www.gametdb.com/robots.txt> | Page |
| Games: MobyGames, types of covers | <https://www.mobygames.com/info/standards/> | Search |
| Games: libretro thumbnails | <https://github.com/libretro-thumbnails/libretro-thumbnails>, <https://docs.libretro.com/guides/roms-playlists-thumbnails/> | Repository, page |
| Games: Steam Library assets, subscriber agreement | <https://partner.steamgames.com/doc/store/assets/libraryassets>, <https://store.steampowered.com/subscriber_agreement/> | Page |
| Wraps: dvdcover.com | <https://dvdcover.com/faq> | Page |
| Films: fanart.tv, keys | <https://medium.com/fanart-tv/what-are-fanart-tv-personal-api-keys-472f60222856> | Search |
| Films: Jellyfin, types of pictures | <https://github.com/jellyfin/jellyfin/blob/master/MediaBrowser.Model/Entities/ImageType.cs> | Repository |
| Films: TMDB, logos | <https://www.themoviedb.org/about/logos-attribution> | Page |
| Practice: Plex, Steam ROM Manager, Skyscraper | <https://www.plex.tv/about/privacy-legal/plex-terms-of-service/>, <https://github.com/SteamGridDB/steam-rom-manager>, <https://gemba.github.io/skyscraper/SCRAPINGMODULES> | Page, repository |
| Logos: Microsoft | <https://www.microsoft.com/en-us/legal/intellectualproperty/trademarks> | Page |
| Logos: Xbox, content of games | <https://www.xbox.com/en-US/developers/rules> | Page |
| Logos: Nintendo | <https://www.nintendo.com/en-gb/Legal-information/Copyright/Copyright-625949.html>, <https://www.nintendo.com/us/terms-of-use/>, <https://press.nintendo.com/>, <https://www.nintendo.co.jp/networkservice_guideline/en/index.html> | Page |
| Logos: PlayStation | <https://www.playstation.com/en-us/legal/copyright-and-trademark-notice/>, <https://www.playstation.com/en-us/legal/website-terms-of-use/>, <https://www.sie.com/en/corporate/release/2010/100727.html> | Page |
| Logos: Steam, PDF of December 2024 | <https://shared.akamai.steamstatic.com/community_assets/images/steamworks_docs/english/steam_brandGuidelines.pdf> | Page |
| Logos: Epic Games | <https://legal.epicgames.com/epicgames/fan-art-policy> | Page |
| Logos: itch.io | <https://itch.io/press-kit> | Page |
| Logos: GOG, terms for publishers | <https://sites.google.com/gog.com/terms-and-conditions/terms-and-conditions> | Page |
| Logos: Simple Icons | <https://shields.io/blog/simple-icons-14>, <https://github.com/simple-icons/simple-icons/blob/develop/DISCLAIMER.md>, <https://github.com/simple-icons/simple-icons/blob/develop/slugs.md> | Third party |
| Law: United States | <https://www.law.cornell.edu/uscode/text/17/101>, <https://www.law.cornell.edu/uscode/text/17/107>, <https://en.wikipedia.org/wiki/Kelly_v._Arriba_Soft_Corp.> | Page, third party |
| Law: nominative fair use | <https://en.wikipedia.org/wiki/Nominative_use> (third party), <https://www3.ce9.uscourts.gov/jury-instructions/node/325> (search, the text of the page wasn't readable) | Third party, search |
| Law: European Union, copyright | <https://www.legislation.gov.uk/eudr/2001/29/article/5>, <https://curia.europa.eu/jcms/upload/docs/application/pdf/2018-08/cp180123en.pdf> | Page |
| Law: European Union, "public" | <https://eulawradar.com/case-c-11715-reha-training-communicating-copyright-protected-works-not-to-the-public-but-to-private-patients/>, <https://www.ictrecht.nl/en/blog/when-does-online-sharing-infringe-copyright-a-new-ruling> | Third party |
| Law: European Union, trademarks | <https://www.legislation.gov.uk/eur/2017/1001/article/14>, <https://cms.law/en/gbr/legal-updates/pre-branded-spare-parts-cjeu-has-its-say-in-audi-trade-mark-case> | Page, third party |
| Law: Germany | <https://www.gesetze-im-internet.de/englisch_urhg/englisch_urhg.html> | Page |
| IMDb: lists, conditions, use of data | <https://help.imdb.com/article/imdb/track-movies-tv/lists-faq/GNQMN47VZSE7KW38>, <https://www.imdb.com/conditions>, <https://help.imdb.com/article/imdb/general-information/can-i-use-imdb-data-in-my-software/G5JTRESSHJBBHTGX> | Page |
| IMDb: API | <https://developer.imdb.com/>, <https://aws.amazon.com/marketplace/seller-profile?id=0af153a3-339f-48c2-8b42-3b9fa26d3367> | Page, prices from search |
| IMDb: files in other tools | <https://github.com/IgnisDA/ryot/blob/HEAD/apps/docs/src/importing/imdb.md>, <https://github.com/josh/imdb-data> | Third party |
| Kinopoisk: terms | <https://yandex.ru/legal/kinopoisk_termsofuse/> | Page |
| Kinopoisk: archive of Yandex ID | <https://www.yandex.ru/support/id/ru/data.md> | Page |
| Kinopoisk: old Excel export | <https://habr.com/en/post/367347> | Third party |
| Kinopoisk: tools of users | <https://github.com/TyranR/kinopoisk-ratings-export>, <https://github.com/Smokelweiss/MovieRatingSync>, <https://github.com/v1tharr/kinopoisk-toolkit> | Third party |
| Kinopoisk: unofficial APIs | <https://poiskkino.dev/>, <https://kinopoiskapiunofficial.tech/> (limit from <https://community.obsidian.md/plugins/kinopoisk-enricher>) | Third party |
| Kinopoisk: IDs in Wikidata | <https://www.wikidata.org/wiki/Property:P2603>, <https://query.wikidata.org/> | Page, query |
| PlayStation: data request, Data Act | <https://www.playstation.com/en-gb/support/account/data-request/>, <https://www.playstation.com/en-ie/legal/eu-data-act/>, <https://www.playstation.com/en-dk/legal/eu-data-act-terms/> | Page |
| PlayStation: terms of the network | <https://www.playstation.com/en-us/legal/psn-terms-of-service/> | Page |
| PlayStation: sheet "Gameplay Detail" | <https://ps-timetracker.com/import> | Third party |
| PlayStation: tools | <https://github.com/achievements-app/psn-api>, <https://github.com/isFakeAccount/psnawp> | Third party |
| Xbox: export, terms | <https://www.microsoft.com/en-us/servicesagreement>, <https://www.microsoft.com/en-us/privacy/privacy-support-requests>, <https://devdocs.xbox.com/reference/live/rest/atoc-xboxlivews-reference> | Page |
| Xbox: tools | <https://github.com/OpenXbox/xbox-webapi-python>, <https://xbl.io/> | Third party |
| Nintendo: play time, app agreement | <https://en-americas-support.nintendo.com/app/answers/detail/a_id/68301>, <https://en-americas-support.nintendo.com/app/answers/detail/a_id/22366>, <https://en-americas-support.nintendo.com/app/answers/detail/a_id/71213> | Page |
| Nintendo: data | <https://nintendo.com/privacy-request>, <https://www.nintendo.com/en-gb/Legal-information/Data-Act-2913095.html> | Page |
| Nintendo: tools | <https://www.npmjs.com/package/nxapi>, <https://github.com/raycast/extensions/tree/main/extensions/switch-game-play-history> | Third party |
| Playnite: official add-ons | <https://codeberg.org/CrowIsTaken/PlayniteExtensions>, <https://playnite.link/> | Page |
| Playnite: PlayStation and Nintendo add-ons | <https://github.com/XenorPLxx/playnite-library-psn>, <https://github.com/XenorPLxx/playnite-library-nintendo>, <https://github.com/JosefNemec/PlayniteAddonDatabase> | Repository |

[tmdb-terms]: https://www.themoviedb.org/api-terms-of-use
[tvmaze]: https://www.tvmaze.com/api
[trakt-943]: https://github.com/trakt/trakt-api/discussions/943
[trakt-policy]: https://github.com/trakt/trakt-api/blob/HEAD/projects/developer/src/lib/guides/api-use-policy.md
[igdb-docs]: https://api-docs.igdb.com/
[twitch-dsa]: https://legal.twitch.com/legal/developer-agreement/
[steam-terms]: https://steamcommunity.com/dev/apiterms
[simkl-rules]: https://api.simkl.org/api-rules
[lb-import]: https://letterboxd.com/about/importing-data/
