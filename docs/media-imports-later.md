# Imports and pictures to consider later

Status: research for a later decision. It adds to [Outside services for films, series, and video games](media-services.md), which this note calls "round two".
Nothing here is a build plan. The stakeholder decided: "Abstract import APIs, do not yet build from real providers, remember which one we have in mind."

All pages were read on 2026-12-24. The [sources](#sources) list how each one was read. **Not verified** marks a claim without a readable primary source.
This note isn't legal advice. Times for work by hand are estimates. Waiting times come from the services.

## Answers in short

**1. PlayStation.** Sony has two different answers, and round two treated them as one. The button in the account gives an Excel file in at most 7 days. One user reports
that it has the complete transaction history, but less detail than the other way. A written request to the privacy team gives another Excel file, after 4 to 8 weeks by a third
party's experience. That one can have the sheet "Gameplay Detail" with play sessions. *By hand: press the button (10 minutes, then up to 7 days), and send the
written request on the same day (20 minutes, then 4 to 8 weeks). Reading both files takes about 30 minutes.*

**2. Xbox.** Microsoft holds "play time per game", but no public source shows it in an export. The only studied export had one file about the use of apps and services. So
expect little. *By hand: create an archive on the privacy dashboard and send one export request (15 minutes, then up to 30 days). Reading takes about 15 minutes.*

**3. Nintendo.** Not verifiable from public sources: no report of a person who opened the file was found. Nintendo's page promises "device usage" and "service usage" in JSON, and names no game titles.
*By hand: sign in at the data portal and download the JSON (about 15 minutes, waiting time unknown). A privacy request is the second way (10 minutes, 45 days in the
United States).*

**4. Playnite.** It is a free library manager for Windows that signs in to stores and joins their lists. The needed part is small, but it uses unofficial interfaces, and the sign-ins break often. Other people
already built it for macOS and Linux: three self-hosted trackers read console libraries and export files. Recommendation: accept a CSV or JSON file of any such tool, plus the
manual procedures of this note. Don't build an own reader. *By hand: nothing now. Later, a trial of one tracker takes about an hour.*

**5. IGDB.** The answer is on an official page that automated readers can open. To the question "Am I allowed to store/cache the data locally?" IGDB answers: "Yes. In fact, we prefer
if you store and serve the data to your end users." It gives no time limit. Open: if "the data" includes the cover pictures, and if the answer replaces the 24-hour rule of Twitch. *By hand: send the one question of
this note to `partner@igdb.com` (5 minutes). The answer time is unknown.*

**6. Covers and spines.** 18 sources are in one table. For spines, no source is usable without a question first, except the own scan and pictures that the user already has. No source publishes its share of games
with a spine. The doubt about real scans is justified: the public scans are concentrated on older platforms. *By hand: scan one own box (about 10 minutes for each box), and send the letters to
ScreenScraper, LaunchBox, and GameTDB (about 30 minutes together).*

## What changes in round two

| Round two | Now |
|---|---|
| One Excel file from Sony | Two ways with different content. Only the written request is reported to have play sessions. |
| IGDB: the FAQ permits storage, "only a summary in a search result" | The same FAQ is in the [official documentation][igdb-docs], and it was read there. Storage is permitted. |
| IGDB: default of 30 days (MQ2) | 30 days can stay as the time for a refresh. No source requires a deletion after 30 days. |
| Playnite is "the best way for consoles", color green | Yellow. It needs Windows, the maintainer stopped the work on the Xbox add-on, and the PlayStation sign-in has an open defect since October 2026. |
| The Xbox add-on is in the "official collection" | The GitHub repository is archived since September 2026. The add-ons moved to Codeberg. |
| Each owner needs an own developer ID of ScreenScraper, or another way | The documentation of RomM states that ScreenScraper gives the ID "to registered members on request". So an ID for each owner looks possible. |
| Without Windows: type the games, or use the CSV format | Self-hosted trackers for Linux and macOS exist and export files |

## PlayStation

### Three official ways

| | A. Button in the account | B. Written request | C. EU Data Act form |
|---|---|---|---|
| Where | Account Management → Privacy Settings → Data Access Requests → Request Data | Europe, Australia, New Zealand: e-mail to `siee.dpo@sony.com`. United States and Canada: the privacy form of PlayStation. | [Form on the Data Act page][ps-dataact] |
| Regions | Sony has the same help page for many countries in Europe, the Americas, and Asia | By the privacy law of the country | Users in the EU |
| Time | "up to seven days for the second email" | 4 to 8 weeks (third party) | Not stated |
| Download | "seven days after receiving the second email" | By the answer | By the answer |
| Format | Excel | Excel (third party) | JSON, also CSV or TSV |
| Content by Sony | "key personal information that SIE processes about you" | Not described | "device usage, device status, system logs, and other event logs" |

Sony's [privacy policy][ps-privacy] lists data that Sony collects, for example "date and time of use, what games or music you play" and "for how long". A collected fact isn't always in the file.

### What people report

| Report | Way | Content |
|---|---|---|
| Comment by "Lance" on [Wololo][wololo], 2022-11-07 | A | "it's not as much detailed. Oh well, at least it includes the whole transaction history" |
| GameStar (search summary) | A | All purchased games with transaction numbers |
| Article on [Wololo][wololo], 2022-11-03 | B | Each started title since 2012, also offline and homebrew, and the connected controllers |
| [PS-Timetracker][ps-timetracker] | B | A sheet "Gameplay Detail" with sessions. Some data is missing, for example days with a trophy but without a session. |

- Trophies as an own sheet: not verified in any report.
- The names of the columns: not verified. PS-Timetracker gives only the name of the sheet.
- A search result showed a shared copy of one person's file, with sections for devices, the wallet, and sessions with title, date, and duration. The copy wasn't opened, because it is personal data
  of another person.

### Procedure

1. Sign in to Account Management on the PlayStation website.
2. Select **Privacy Settings**, then **Data Access Requests**, then **Request Data**, then **OK**.
3. Wait for the second e-mail, at most 7 days. Open its link within 7 days. The Excel file downloads.
4. On the same day, send the written request (way B). Ask for this category, in the words that PS-Timetracker recommends: "Game sessions and times, and other on-console activity (activities taking place on
   the device itself)". Also ask for the list of purchased games and the list of trophies.
5. Give the online ID, the e-mail of the account, and one more proof, for example the serial number of the console. Don't send a password or an `npsso` value.
6. Keep both files on the own computer. They contain addresses, payment data, and device numbers. Never put a file in the repository.
7. Write down for each file only the names of the sheets and columns, and the answers to these questions:

| Question | Enough for an import when |
|---|---|
| Is there a title for each game? | Yes. This is the minimum. |
| Is there a platform (PS3, PS4, PS5, Vita)? | Yes, or the product code shows it |
| Is there an ID, for example `CUSA` or `PPSA`? | Helpful, not required |
| Is there a duration, or a start and an end of each session? | Yes, for the hours |
| Are three known games in the file: an old one, one from a disc, and one from PlayStation Plus? | All three. Otherwise the import must show a warning about gaps. |
| Do the hours of one game agree with the profile on the console? | The difference is small |
| Are video apps mixed with games? | They can be left out by name |

**Result:** titles and durations → the file is enough for an import. Only purchases → it is enough for the list of digital games, without hours. Otherwise → use the manual list below.

### Copy or save by hand, without a tool

| Page | What it shows | What it doesn't show |
|---|---|---|
| Account Management → **Order History** (web), **Transaction History** (console, app) | Purchases in a date range. The default is the last two years. | Games on disc. A download button isn't in Sony's help page. |
| Game Library on the console | Games purchased from the PlayStation Store | An export |
| Trophies on the console and in the app | Trophies for each game | An export (none found) |

The Order History is a web page, so the user can select a long date range, and copy the text or print it to PDF. The details open for each transaction. How well a copy
goes into a spreadsheet isn't verified.

## Xbox

### Categories

| Way | What Microsoft names | Games in it? |
|---|---|---|
| Privacy dashboard → **Download your data** → **Create new archive** | "App & service usage and any other data that you want to download". A forum answer of 2024 also lists browsing, search, and location. | Not verified |
| Request to the privacy team: "Export my data" | An archive at `account.microsoft.com/privacy/download-data` "within 30 days" | Not verified |
| [Privacy FAQ][ms-faq] about Xbox | "Some data is available to view and edit by accessing My Xbox on the Xbox console or on the Xbox.com website" | No download is named |

- The [privacy statement][ms-privacy] says that Microsoft collects "Which games you play and apps you use, your game progress, achievements, play time per game, and other play statistics".
- A [study of 2025][arxiv] received one file from Microsoft: `ProductAndServiceUsage.csv` with "date, end-date, aggregation, app name, and app publisher". The authors call the answer incomplete. They don't mention Xbox.
- No report about game history, achievements, or play time in the export was found.

### Procedure

1. Sign in at `account.microsoft.com/privacy`.
2. Select **Download your data**, then **Create new archive**. Select all categories.
3. Send the second request on Microsoft's page for privacy requests: "Make a request related to a personal Microsoft account" → "Export my data". It takes up to 30 days.
4. If the form has a text field, ask for "Xbox title history, minutes played for each title, and achievements".
5. Look in the archive for the title of one game that was played for many hours. Search all files for this title.
6. Look for `ProductAndServiceUsage.csv`. An app name with a start and an end can be a game, also on a PC.

**By hand without an export:** the order history is at `account.microsoft.com/billing` → **Order history**. The achievements and the hours are on the profile in the Xbox app. No download was found for either.

## Nintendo

### What Nintendo returns

| | Data portal (EU Data Act) | Privacy request (GDPR) | Privacy request (Americas) |
|---|---|---|---|
| Where | [Portal page][ndp], after sign-in | Contact page of Nintendo of Europe | [Request page][nintendo-privacy], a form after sign-in |
| Names in Nintendo's text | "device usage, hardware component status, device settings, user preferences, error reports, internal status of firmware, and statistical information", also "service usage" | "access to [the] personal data stored by Nintendo" | "a digital copy of the categories and specific pieces of information we hold about you" |
| Format | JSON | "structured, commonly used and machine-readable" for data that the user provided | Not stated |
| Time | Not stated | Not stated on the page that was read. The GDPR sets one month as the normal limit. | 45 days, or a notice of a longer time |
| Condition | The console is linked to the Nintendo Account | Proof of identity | Proof of identity |
| Play activity with titles and hours | **Not verified** | **Not verified** | **Not verified.** The page says that usage data can include "the content that you've played or purchased". |
| Purchase history | Not named | Not verified | Not verified |

- Devices of the portal: Switch, Switch OLED, Switch Lite, Switch 2, Alarmo, and controllers. Services: Parental Controls, the Nintendo Switch App, and others.
- The portal page exists for the countries of Nintendo of Europe, also for the United Kingdom, Switzerland, and South Africa. If users outside the EU get data: not verified.
- Searches in English and German found no person who describes the files. The site of Reddit excludes automated readers, so its threads weren't read.
- The law covers data that is "readily available". Nintendo stores data on its servers "only [...] for as long as necessary", so old years can be missing.

### Procedure

1. Make sure that each console is linked to the Nintendo Account and was online recently.
2. Open [the portal page][ndp] in the own country's version and sign in.
3. Download the data for each console and each service.
4. Send the privacy request too. Ask for "play activity for each title with dates and total time, and the purchase history of the Nintendo eShop".
5. Search the JSON files for the name of one known game. Without a result, search for `titleId`, `applicationId`, `playTime`, `minutes`, and a 16-digit code that starts with `0100`. These names are a guess from
   the unofficial interfaces, not from Nintendo's documentation.
6. Write down only the names of the fields and the answers:

| Result | Meaning |
|---|---|
| Game names and minutes | Enough for an import |
| Codes and minutes, without names | Possible, but it needs a table of codes and names |
| Only settings, errors, and hardware data | Not useful. Use the lists below. |

### Copy by hand, without a tool

| Place | What it shows | Limit |
|---|---|---|
| Nintendo Store app → User Page → Play Activity | All played games, with filters for the first day and the total time. Also games of 3DS and Wii U until February 2020. | Since the day of the link to the console. A [report][seth] says that the text can't be selected, and that durations have steps of 15 minutes. |
| Profile on the Switch 2, Nintendo Switch App | Total time | The 20 games played most recently |
| Virtual Game Cards, on the console or on the account page | All digital games of the account | No games on cards, no hours |
| Nintendo Account → Transaction History | Purchases | The last two years |
| Receipts by e-mail | Each purchase in the eShop | Only when the user still has the e-mails |

The Nintendo Store app is the best manual source: it is the only official place with titles, first day, and total time together. A user with 100 games needs one to two hours to type them.

## Playnite

### What it is

1. Playnite is a library manager for games: it shows the games of many stores and emulators in one window.
2. Its license is MIT. Josef Nemec leads it. Version 10.68 came on 2026-12-24.
3. It runs on Windows 10 and 11 only. The [documentation][playnite11] of the alpha of version 11 says that "final Playnite 11 won't support Linux". A Linux version is a later wish, and no macOS version was found.
4. It gets a console library through add-ons. The user signs in at the console service in a window of Playnite, and the add-on uses this session.
5. The core has a backup only for Playnite. Files for other programs come from add-ons.

### Console add-ons

| | PlayStation | Xbox | Nintendo |
|---|---|---|---|
| Add-on | `playnite-library-psn` (XenorPLxx), MIT | Collection of Josef Nemec, MIT on GitHub, now on Codeberg | `playnite-library-nintendo` (XenorPLxx), no license found |
| Access | The user's session: the `npsso` cookie | The user's session: OAuth sign-in of Microsoft | The user's session: cookies of the account website |
| Interface | Internal interface of the website, and the interface of the mobile app with the client ID of Sony's Android app | `titlehub.xboxlive.com` and `userstats.xboxlive.com`. Services of Xbox, not offered to other apps. | The web page "Virtual Game Cards" and the shop interface behind it |
| Official for this use | No | No | No |
| Data | Title, platform, title ID, minutes, number of starts, last played. PS3, Vita: from the trophies, without hours. | Title, title ID, devices, minutes, last played | Title, platform, application ID. No hours and no dates. |
| Known gaps | Games on disc: a user [reports][psn42] that Sony hides them until the user buys the game or an add-on | Users report that old titles are missing | Games on cards |

### The CSV file

Library Exporter Advanced writes one CSV file with commas. The user selects the columns.

| Need of the import | Column | Note |
|---|---|---|
| Title | Name | |
| Platform | Platforms | Several values in one cell are possible |
| Store | Sources | For example "PlayStation" |
| ID | Game ID | The ID at the store, for example the Steam app ID or the title ID of PlayStation. **No column for an IGDB ID.** |
| Play time | Time played | A plain number. Playnite counts in seconds, so the import must convert it. Check this with a real file. |
| Dates | Last played, added, release date | Written in the date format of the user's Windows |
| Status, rating, notes | Completion status, user score, notes | |

The names of the columns are in the language of Playnite. So the import needs a step in which the user assigns the columns, or the guide must ask for English.

### Can we rebuild the needed part for macOS and Linux?

**Technically yes. With permission of the services, no.** The needed part has three steps: the user signs in, the tool asks for the lists, and the tool writes a file. None of it needs Windows. The difficult part is the maintenance
of the sign-ins, and the terms.

| | PlayStation | Xbox | Nintendo |
|---|---|---|---|
| Clause | "You may not use viruses, spyware, or automated methods, such as bots or scripts to interact with Content, or otherwise in connection with your Account." ([10.7][ps-terms]) | "Don't circumvent any restrictions on access to, usage, or availability of the Services (e.g., attempting to "jailbreak" an AI system or impermissible scraping)." ([Services Agreement][msa], 2026-09-30) | "you may not (a) [...] reverse engineer [...] (b) bypass, modify, decrypt, defeat, tamper with, or otherwise circumvent any of the functions or protections of the Application" ([Nintendo Store app][nintendo-app], 11/2025) |
| Allowed? | No, by the text | Unclear. The agreement also forbids to "reverse engineer" the services and to use them "in any unauthorized way that could interfere with anyone else's use". It has no clause about reading the own library. | No for the interface of the app. Unclear for the website: the Nintendo Account agreement wasn't readable. |
| Possible punishment | "restrict, suspend or terminate your Account and PlayStation Device" | Suspension under the general rules | "suspend or disable your access" to the app |
| Reports of bans | None found for reading a library. The authors of PSNAWP warn: "Excessive use of API may lead to your PSN account being temporarily or permanently banned." | None found | `nxapi` reports that Nintendo blocked "a small number of users" from SplatNet 3, one game service, in 2023. They used another application. No blocked account was reported. |
| Life of the sign-in | About 2 months | A user reports a new sign-in every few days | About 2 years for the token of the app. For the website: not verified. |

"None found" isn't proof that there are none. A lost account also means lost digital games.

**How often the add-ons broke**, counted by the titles of the issues on 2026-12-24:

| Add-on | Issues | About sign-in or refused requests | State |
|---|---|---|---|
| PlayStation | 41 since 2021 | 11, at least one in each year since 2022 except 2025 | [Issue 44][psn44] is open since 2026-10-05: the sign-in fails for several users. A pull request has a fix, and a user confirms that it works. |
| Nintendo | 15 since 2022 | 4, three of them in 2026 | Releases in October 2026 repaired the sign-in for several languages |
| Xbox | About 40 results with "Xbox" in the title, since 2020 | 6 | The maintainer on [2026-09-21][xbox499]: "I don't have bandwidth to maintain Xbox plugin anymore". Before: "Xbox plugin uses "sketchy" API that has multiple issues". |

An own tool would have the same breaks. A fair expectation is one or more repairs each year for each console.

### Tools for macOS and Linux that exist already

| Tool | Runs on | Consoles | Files it writes | State |
|---|---|---|---|---|
| [Vestigo][vestigo] (before: PlayTracker) | Docker | PlayStation (`npsso`), Xbox (through OpenXBL), Nintendo (token of the app, with minutes and first and last day) | JSON, CSV, a CSV for Yamtrack, SQLite | MIT, very active, 0 stars |
| [Playroom][playroom] | Docker, Node.js | PlayStation (`npsso`), Xbox (OpenXBL). Nintendo by hand. | JSON, CSV: `title`, `platform`, `system`, `hours`, `lastPlayed`, `completed`, and others | AGPL-3.0, active, 36 stars |
| [VGTracker][vgtracker] | Self-hosted, Python | PlayStation (`npsso`), Xbox (OpenXBL) | JSON backup | MIT, active, 0 stars |
| `nxapi` | macOS, Linux, Windows | Nintendo: play records, Parental Controls | JSON | AGPL-3.0, active |
| `psn-api`, PSNAWP | Libraries for programmers | PlayStation | What the program writes | Active |
| `xbox-library-export` | Browser script on `xbox.com` | Xbox, only purchased games | JSON with title, platforms, minutes, last played, purchase date | CC BY 4.0, 3 commits, 0 stars |
| NX Activity Log | A modified Switch | Nintendo | JSON | **Never recommend it.** A modified console can be blocked by Nintendo. |
| Playnux | Linux | Xbox. No PlayStation in its description. | No export found | MIT, 1 star |
| Lutris | Linux | No console service found | A list from the command line | Active |
| GameHub, Cartridges | Linux | No console service found | Not checked | Archived |

- Nobody ran these tools for this note. The table comes from their own documentation.
- They use the same unofficial interfaces as Playnite, so the clauses above apply to them too.
- They store a sign-in that opens the account of the user. A `npsso` value is as sensitive as a password.
- OpenXBL is a central service (150 free requests each hour, "Not affiliated with Microsoft or Xbox"). The user gives it access to the Microsoft account.

### Options, by risk and effort

| | Option | Risk for the account | Effort for us | Gives |
|---|---|---|---|---|
| (d) | Nothing for consoles in the first version | None | None | Users type the games |
| (b) | A documented manual procedure: the data requests, and the lists of this note | None | Small: a guide | Purchases, perhaps hours |
| (a) | Import any CSV or JSON file, and the user assigns the columns | None from our side. The user selects the tool and its risk. | Medium: one importer for all tools | Titles, platforms, hours, last day |
| (c) | An own small tool with the user's own session | High for PlayStation and Nintendo, unclear for Xbox | Large, and repairs each year | The same as (a) |

**Recommendation: (a) together with (b).** In the first version, design only the abstract interface, as decided. The reasons:

1. One importer with a step for the columns covers Playnite, Vestigo, Playroom, Grouvee, HowLongToBeat, and an own spreadsheet. It works on each system.
2. The library never gets a token or a password of a console account.
3. When a sign-in breaks, the repair is the work of the tool's author.
4. The data files of the services fit the same interface when a real file shows useful content.
5. Option (c) breaks the text of Sony's terms, and an official product of the project would carry this risk for each user.

The guide can say that such tools exist and that their sign-ins aren't official. It must not recommend one tool before a person tried it.

## IGDB

### The clauses

| Topic | Text | Source |
|---|---|---|
| Access | "The IGDB.com API is free for non-commercial usage under the terms of the Twitch Developer Service Agreement." | [Documentation][igdb-docs] |
| **Storage** | "3. Am I allowed to store/cache the data locally? Yes. In fact, we prefer if you store and serve the data to your end users. You remain in control over your user experience, while alleviating pressure on the API itself." | Documentation, FAQ |
| Pictures | "Images that are removed or replaced from IGDB.com exist for 30 days before they are removed. Keep that in mind when designing cache logic." | Documentation, Images |
| Rate | "There is a rate limit of 4 requests per second." "You are able to have up to 8 open requests at any moment in time." | Documentation |
| Commercial use | "Yes, we offer commercial partnerships for users looking to integrate the API in monetized products. From our side, as part of the partnership, we ask for user facing attribution". The API "is free for both non-commercial and commercial projects". | Documentation, FAQ 1 and 2 |
| Attribution, partners | "attribution that is visible to your users and located in a static location (e.g. not in a change log)" | Documentation, FAQ 4 |
| Attribution, everyone | "You must ensure that there is a clear path to the source from displays of Program Materials in Your Services." | [Agreement][twitch-dsa], VII.C |
| After the end, partners | "You are allowed to keep all data you retrieve from the API" | Documentation, FAQ 5 |
| After the end, everyone | "you must cease use of all Program Materials and delete all Twitch Data" | Agreement, term |
| 24 hours | "Do not store copies of Twitch Content or Program Materials, unless you: (a) obtain prior written authorization from Twitch (through these terms or otherwise); [...] or (c) cache such information for only a twenty-four hour time period without further sharing it with third parties." | Agreement, Schedule 1, C |
| Fresh data | "You must update Program Materials used in Your Services frequently" | Agreement, VII.B |
| Sharing | "Re-syndication and re-distribution of Program Materials or data as available from a Twitch API is prohibited." | Agreement, Schedule 1, C |
| Mixing | "You must not commingle Program Materials" | Agreement, VII.A |

The agreement was last modified on 2024-12-04. The documentation has no date.

**What "cache" means there:** the FAQ uses "store/cache" as one idea: the app keeps the data and gives it to its own users. The agreement uses "cache" for a copy of at most 24 hours. Schedule 1 applies to "Twitch
APIs", which are "specifically found here: `https://dev.twitch.tv`". IGDB has its own address and documentation.

### What is allowed

| Point | Result |
|---|---|
| A non-commercial, self-hosted app stores texts and facts of IGDB | **Allowed.** The FAQ answers this directly. It has no time limit. |
| It serves them to its own users | **Allowed** by the same answer |
| A key for each owner, at most 4 requests per second | **Allowed** |
| An app that earns money | Only with a partnership. The contact is `partner@igdb.com`. |
| Store cover pictures | **Probably allowed.** The FAQ says "the data", and the page about images expects a cache. No sentence names stored covers. |
| The FAQ replaces the 24-hour rule | **Probably.** The agreement accepts a written authorization "through these terms or otherwise", and the FAQ is a written text of the operator. No text states the connection. |
| The FAQ applies to users without a partnership | **Probably.** It is in the part "Business related FAQ". Question 3 has no limit to partners, while questions 1, 4, 5, and 6 name the partnership. |
| Show data to a friend from another instance, or put it in an export file | **Unclear.** Keep the default of round two: the friend's instance asks IGDB itself. |
| Mix data of IGDB with Wikidata in one record | **Unclear.** Keep the source of each field. |
| The rights of the publisher in the cover | Not given by IGDB. See the [rights map](media-services.md#rights-map). |

**Consequence:** the maximum age of 30 days can become a time for a refresh. When IGDB is offline, the record can stay. When the owner stops the use of IGDB, delete its data.

### The one question for the letter

Send it to `partner@igdb.com`, without the name of an instance or a user:

> Does answer 3 of your FAQ ("Am I allowed to store/cache the data locally? Yes.") also cover cover images, stored without a time limit by a free, non-commercial, self-hosted app where each owner uses an own API key, so that the 24-hour rule in
> Schedule 1 of the Twitch Developer Services Agreement doesn't apply?

## Covers and spines

### All sources to consider later

Status words: **usable** = usable now, **ask** = ask first, **no** = not usable.

| Source | Has | Way | License or terms of the pictures | Ask what, and whom | Spine coverage | Status |
|---|---|---|---|---|---|---|
| Own scan or photo | All | Upload | The rights of the publisher stay | Nobody | What the user scans | **usable** |
| Own folder of LaunchBox, ES-DE, or a similar program | Front, spine, back, disc | Upload of the folder | The terms of the origin | Nobody | As the origin | **usable**, private instance only |
| ScreenScraper | Front, back, spine, full wrap, disc | API, account of the user and a developer ID | "licensed under the terms of Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International". Its credits name The Cover Project, GameTDB, and others as origins, so the license isn't sure for each picture. | A developer ID for each owner, and the permission to store: the team, in its forum | Older consoles, no share published. 144,277 games in January 2021, without a number for spines. | **ask** |
| LaunchBox Games Database | Front, back, spine, disc, logo | Data file, website. RomM reads it. | None found. `robots.txt` excludes AI readers, so its pages weren't read again. | A license for free apps: the LaunchBox team | Retail spines since the type exists, several regions for some games. No share published. | **ask** |
| GameTDB | Front, full wrap, disc | Website | None found | Use by a free app: the site's contact | "full cover for every US Wii game" since March 2024 (search summary). Switch: gaps. Nintendo and PS3 only. | **ask** |
| The Cover Project | Full wrap, custom and retail | Website | Not readable: the site refuses automated readers | Use and automatic access: the site | Many older platforms, also Switch. No number found. | **ask** |
| Internet Archive: box scans by Gaming Alexandria and others | Box, partly with the spine, manual, disc | API, open download | Only 2 of 2,825 items have a license field | Each uploader. The publisher keeps the rights. | 2,825 items with the mark `hiresscans`: 946 name PlayStation 2, 52 GameCube, 34 Xbox, 2 Wii, 1 Switch. No PS5. | **ask** |
| Internet Archive: GBA box scans by one collector | Front, back, side | As above | "I would appreciate it if people didn't use it for such things without my permission" (ads, paywalls, repro boxes) | The collector | Game Boy Advance only | **ask** |
| EmuMovies | Front, spine packs, disc, logo | Website and program, account | No license found on the rules page | Use by another app: the team | Single packs, for example 1,178 spines for Sega Genesis | **ask** |
| LaunchBox forum, packs by users | Front, back, spine | Download, account | Not read: `robots.txt` excludes AI readers | Each author | Search summaries: more than 600 Xbox 360 games (EU), about 888 NES games | **ask** |
| dvdcover.com | **Films**, series, games: full wrap, disc label | Website. High quality for members. | No license. Its FAQ: "for digital archiving [...] assuming you own the original, for personal private use" | API and use: the site | Films on DVD and Blu-ray, PS1 to PS5, Switch. No share. | **ask** |
| fanart.tv | **Films**, series: disc, logo, poster. No spine found. | API, project key and a personal key | Not readable: the site refuses automated readers | Storage and use: the site | None | **ask** |
| MobyGames | Front, back, disc. Spine: not verified. | Paid API | Not read: `robots.txt` excludes AI readers | Price and storage: MobyGames | Not verified | **no**, paid key |
| IGDB | Front of games | API, key of the owner | See [IGDB](#igdb) | The one question above | None | **usable** |
| TheGamesDB | Front and back, fan art, logo | API, key with a monthly number of requests | No terms for pictures found. The GPL-3.0 in its API description is for the software. | Storage and license: the site | No spine in its API description | **ask** |
| SteamGridDB | Front, logo, banner. Mostly made by users. | API, key with a Steam account | Not read: `robots.txt` excludes AI readers | Use by other apps: the site | None | **ask** |
| libretro thumbnails | Front of older games | Download | The repository has no license | The project | None | **ask** |
| TMDB, TVmaze | **Films**, series: poster | API | See [round two](media-services.md#sources-of-titles) | For TMDB: is a part of a poster a derivative? | None. No disc art. | **usable** |

The Spine Archive isn't in the table: it has spines that fans designed, for printing. They aren't original.

### How practical are real scans?

- **No source publishes a share of games with a spine.** Each percentage would be a guess.
- Older consoles have the most scans: NES, Genesis, Game Boy Advance, PlayStation 1 and 2, GameCube, Wii.
- PS4, PS5, Xbox Series, and Switch are weak in all public numbers that were found. A game that exists only as a download has no box and no spine.
- Several databases copied from each other. ScreenScraper credits The Cover Project, and a pack in the LaunchBox forum does too. So a second source doesn't add its complete number.
- The pixel sizes vary: spines in the LaunchBox database are from 25 × 512 to 276 × 1600 in the summaries that were seen.

**Meaning for the room:** the designed spine is the normal case, also for a user with good sources. An original spine is a bonus for older games and for own scans.

**A cheap measurement before any decision:** take 50 games of a real shelf, look each one up by hand on ScreenScraper and in the LaunchBox database, and count the spines. It takes about one to two hours. No public number
replaces it.

## Providers in mind for the import interface

Colors: 🟢 permitted, 🟡 a condition or an open point, 🔴 against the terms. "✓" = yes, "–" = no, "?" = not verified.

### Files and mechanisms

| Provider | What a user can bring today without a tool | What a tool could read later | Risk of the tool |
|---|---|---|---|
| Letterboxd | ZIP with CSV files | API only by request | 🟢 file |
| Trakt | ZIP with JSON files | Official API, device code | 🟢 |
| IMDb | CSV | None | 🟢 file |
| Kinopoisk | Nothing official. A CSV file of a browser tool. | None | 🟡 file |
| Steam | Nothing | Official API, public profile and the owner's key | 🟢 |
| PlayStation | Excel, way A or B. JSON, CSV, or TSV from the Data Act form. | Session of the user (`npsso`) | 🟡 file, 🔴 session |
| Xbox | Archive of Microsoft, CSV or other | Session of the user, or OpenXBL | 🟡 file, 🟡 session |
| Nintendo | JSON of the data portal | Session of the website, or token of the app | 🟡 file, 🔴 token |
| Playnite | – (needs the program and an add-on: CSV) | – | 🟢 file |
| Vestigo, Playroom, VGTracker | – (needs the program: CSV or JSON) | – | 🟢 file |
| `nxapi`, `xbox-library-export` | – (needs the tool: JSON) | – | 🟡 file |
| Grouvee, HowLongToBeat | CSV | None | 🟢 file |
| Own spreadsheet | CSV in the format of [round two](media-services.md#playnite-and-other-files-for-games) | – | 🟢 |

### Fields

| Provider | Title | Platform | IDs | Play time | Dates | Rating | Status |
|---|---|---|---|---|---|---|---|
| Letterboxd | ✓ | – | Own link | – | Day of watching, day of the entry | 0.5 to 5 | Watched, watchlist |
| Trakt | ✓ | – | Trakt, IMDb, TMDB, TheTVDB | – | Time of each watch | 1 to 10 | Watched, watchlist |
| IMDb | ✓ | – | IMDb | – | Day of the rating | 1 to 10 | Watchlist |
| Kinopoisk | ✓ | – | Kinopoisk | – | Time of the rating | 1 to 10 | – |
| Steam | ✓ | PC | Steam app ID | Minutes | – | – | – |
| PlayStation, way A | ✓ (purchases) | ? | Transaction number | ? | Purchase | – | – |
| PlayStation, way B | ✓ | ? | ? | Sessions | Each session | – | – |
| PlayStation, session | ✓ | ✓ | Title ID | Minutes, PS4 and PS5 | First and last day | – | Trophy progress |
| Xbox, archive | ? | ? | ? | ? | ? | – | – |
| Xbox, session | ✓ | ✓ | Title ID | Minutes | Last day | – | Achievements |
| Nintendo, portal | ? | ? | ? | ? | ? | – | – |
| Nintendo, website | ✓ | ✓ | Application ID | – | – | – | – |
| Nintendo, app token | ✓ | ✓ | ? | Minutes | First and last day | – | – |
| Playnite | ✓ | ✓ | ID at the store | Seconds | Last day, added | 0 to 100 | Completion status |
| Playroom | ✓ | ✓ | ? | Hours | Last day, completed | ✓, scale not verified | Completed |
| Vestigo | ✓ | ✓ | ? | ✓ | ✓ | ✓, scale not verified | ✓ |
| Grouvee | ✓ | ? | Giant Bomb | Seconds for each date | Start, end | 1 to 5 | Shelves, statuses |
| HowLongToBeat | ✓ | ✓ | – | ✓ | Start, completion | 0 to 100 | Playing, backlog, completed, retired |

### What the interface must be able to hold

1. **Only the title is certain.** Each other field can be missing, and "missing" is different from "zero". A game of Nintendo without hours isn't a game with 0 hours.
2. **IDs are pairs** of a provider and a text, for example `steam:620` or `psn:CUSA00900`. One entry can have several.
3. **Play time has a unit and a form:** a total, or a list of sessions. The sources use seconds, minutes, and hours.
4. **Dates have a meaning:** watched, first played, last played, started, completed, purchased, rated, added. The last day of play isn't the day of the end.
5. **Ratings have their scale** with them, and the original value stays.
6. **One game can have several platforms** and several holdings.
7. **The origin has two parts:** the service (PlayStation) and the tool that wrote the file (Playnite). Two files with the same service must not count the hours two times.
8. **Columns are assigned by the user**, because names and dates of Playnite's file depend on the language.
9. **Inputs are a file or a set of files:** CSV, TSV, JSON, XLSX, ZIP. XLSX is new against round two.
10. **No input is a password or a token** in the first version.

## What couldn't be verified

| Open point | What would verify it |
|---|---|
| Sheets and columns of both Excel files of Sony | A real file from each way |
| If Sony still sends "Gameplay Detail" in 2026. PS-Timetracker has no date on its page. | The written request |
| Games in the archive of Microsoft | A real archive of an account with Xbox games |
| Games in the JSON of Nintendo, and the use of the portal outside the EU | A real download |
| The Nintendo Account agreement. The page needs JavaScript. | Reading it in a browser |
| The number of bans for reading an own library | Nobody publishes it |
| The CSV files of Playnite, Vestigo, and Playroom | One real file each |
| Storage of covers from IGDB | An answer to the one question |
| The share of games with a spine for each platform | The count of 50 games |
| The picture terms of The Cover Project, fanart.tv, SteamGridDB, MobyGames, LaunchBox, and GameTDB | Reading by a person, or a letter |

## Sources

Read on 2026-12-24. "Date" is the date of the content, when the page has one.

**Sites that weren't read** because they exclude or refuse automated readers: `igdb.com`, `thecoverproject.net`, `fanart.tv`, `steamgriddb.com`, `mobygames.com`, `gamesdb.launchbox-app.com`, `forums.launchbox-app.com`, `segaretro.org`, `reddit.com`, `gamestar.de`,
the post about Playnite 11 on Patreon. GameTDB wasn't read again. Facts about them come from search summaries or other pages.

**One mistake:** a script read the `robots.txt` of `codeberg.org` and in the same run called the `/api/` and `/raw/` paths, which that file excludes for robots. It wasn't repeated. The facts about Codeberg in this note
come from its permitted pages.

| Topic | URL | Read as | Date |
|---|---|---|---|
| Sony: data request | <https://www.playstation.com/en-gb/support/account/data-request/> | Page | |
| Sony: privacy policy | <https://www.playstation.com/en-gb/legal/privacy-policy/> | Page | |
| Sony: Data Act | <https://www.playstation.com/en-ie/legal/eu-data-act/> | Page | |
| Sony: order history | <https://www.playstation.com/en-gb/support/store/check-ps-store-transaction-subscription-service/> | Page | |
| Sony: terms, United States | <https://www.playstation.com/en-us/legal/psn-terms-of-service/> | Page | |
| Sony: reports of users | <https://wololo.net/2022/11/03/the-amount-of-data-sony-keeps-about-your-playstation-activity-is-insane/>, <https://ps-timetracker.com/import> | Third party | 2022-11, no date |
| Sony: report about purchases | <https://www.gamestar.de/artikel/sony-playstation-kontodaten-einfordern,3456850.html> | Search | |
| Microsoft: FAQ, statement, agreement | <https://www.microsoft.com/en-US/privacy/faq>, <https://www.microsoft.com/en-us/privacy/privacystatement>, <https://www.microsoft.com/en-us/servicesagreement> | Page | Agreement: 2026-09-30 |
| Microsoft: archive | <https://learn.microsoft.com/en-us/power-automate/privacy-dsr-export-msa> | Page | |
| Microsoft: steps and categories by users | <https://learn.microsoft.com/en-us/answers/questions/4742584/how-do-i-export-all-of-my-microsoft-account-data>, <https://learn.microsoft.com/en-us/answers/questions/4691541/i-want-request-data-microsoft-account> | Forum | 2025-01, 2024-12 |
| Microsoft: study of exports | <https://arxiv.org/html/2503.04259v1> | Third party | 2025-03 |
| Microsoft: order history | <https://support.microsoft.com/en-gb/accounts-billing/view-your-microsoft-store-order-history> | Search | |
| Nintendo: portal, Data Act | <https://www.nintendo.com/en-gb/Legal-information/Data-Access-via-the-Data-Portal-3187296.html>, <https://www.nintendo.com/en-gb/Legal-information/Data-Act-2913095.html> | Page | |
| Nintendo: privacy requests | <https://nintendo.com/privacy-request>, <https://www.nintendo.com/en-gb/Legal-information/Contact-and-My-Nintendo-Website-Privacy-Policy-1810398.html> | Page | |
| Nintendo: play activity | <https://en-americas-support.nintendo.com/app/answers/detail/a_id/68647>, <https://en-americas-support.nintendo.com/app/answers/detail/a_id/68301> | Page | |
| Nintendo: purchases | <https://www.nintendo.com/en-gb/Support/Nintendo-Switch/How-to-View-Nintendo-eShop-Purchase-History-on-Nintendo-Switch-2-or-Nintendo-Switch-1508501.html> | Page | |
| Nintendo: agreement of the store app | <https://en-americas-support.nintendo.com/app/answers/detail/a_id/71213> | Page | 11/2025 |
| Nintendo: play activity can't be copied | <https://sethmlarson.dev/nintendo-switch-play-activity-ocr> | Search | |
| Playnite: program, releases | <https://github.com/JosefNemec/Playnite> | Repository | 2026-12-24 |
| Playnite: version 11, Linux | <https://api.playnite.link/docs/wpfdevel11/manual/intro.html>, <https://www.gamingonlinux.com/2025/02/popular-game-launcher-playnite-will-get-linux-support-but-its-still-a-while-away/> | Page, third party | 2025-02 |
| Playnite: Xbox add-on | <https://github.com/JosefNemec/PlayniteExtensions>, <https://codeberg.org/CrowIsTaken/PlayniteExtensions> | Repository | 2026-09, 2026-12 |
| Playnite: PlayStation add-on | <https://github.com/XenorPLxx/playnite-library-psn> | Repository | 2026-10 |
| Playnite: Nintendo add-on | <https://github.com/XenorPLxx/playnite-library-nintendo> | Repository | 2026-10 |
| Playnite: CSV add-on | <https://github.com/darklinkpower/PlayniteExtensionsCollection/tree/master/source/Generic/LibraryExporter> | Repository | |
| Trackers | <https://github.com/cmgfender/playtracker>, <https://github.com/HexGuardSec/playroom-selfhosted>, <https://github.com/ashstancill/VGTracker> | Repository | 2026-11 to 2026-12 |
| Nintendo tool | <https://github.com/samuelthomas2774/nxapi> | Repository | 2026-09 |
| PlayStation tools | <https://github.com/isFakeAccount/psnawp>, <https://github.com/achievements-app/psn-api> | Repository | 2026-10, 2026-08 |
| Xbox tools | <https://github.com/1959771708/xbox-library-export>, <https://xbl.io/> | Repository, page | 2026-11 |
| Linux programs | <https://github.com/playnux-launcher/Playnux>, <https://github.com/lutris/lutris>, <https://github.com/tkashkin/GameHub>, <https://github.com/kra-mo/cartridges> | Repository | |
| IGDB: documentation and FAQ | <https://api-docs.igdb.com/> | Page | |
| Twitch: developer agreement | <https://legal.twitch.com/legal/developer-agreement/> | Page | 2024-12-04 |
| ScreenScraper: license, credits | <https://www.screenscraper.fr/faq.php> | Page | 2026-12-23 |
| RomM: ScreenScraper, LaunchBox | <https://docs.romm.app/5.5.0/getting-started/metadata-providers/>, <https://github.com/rommapp/romm/pull/5129> | Third party | |
| Internet Archive: counts, two items | <https://archive.org/advancedsearch.php>, <https://archive.org/details/game-boy-box-art>, <https://archive.org/details/ratchet-and-clank-ps2-hiresscans> | Query, metadata | 2021, 2020 |
| EmuMovies: spine pack, rules | <https://emumovies.com/files/file/1591-sega-genesis-boxes-spine-pack-1178/>, <https://emumovies.com/terms/> | Page | |
| TheGamesDB: API description | <https://api.thegamesdb.net/spec.yaml> | Page | |
| dvdcover.com: FAQ | <https://dvdcover.com/faq> | Page | |
| The Spine Archive | <https://thespinearchive.com/> | Search | |

[ps-dataact]: https://www.playstation.com/en-ie/legal/eu-data-act/
[ps-privacy]: https://www.playstation.com/en-gb/legal/privacy-policy/
[ps-terms]: https://www.playstation.com/en-us/legal/psn-terms-of-service/
[ps-timetracker]: https://ps-timetracker.com/import
[wololo]: https://wololo.net/2022/11/03/the-amount-of-data-sony-keeps-about-your-playstation-activity-is-insane/
[ms-faq]: https://www.microsoft.com/en-US/privacy/faq
[ms-privacy]: https://www.microsoft.com/en-us/privacy/privacystatement
[msa]: https://www.microsoft.com/en-us/servicesagreement
[arxiv]: https://arxiv.org/html/2503.04259v1
[ndp]: https://www.nintendo.com/en-gb/Legal-information/Data-Access-via-the-Data-Portal-3187296.html
[nintendo-privacy]: https://nintendo.com/privacy-request
[nintendo-app]: https://en-americas-support.nintendo.com/app/answers/detail/a_id/71213
[seth]: https://sethmlarson.dev/nintendo-switch-play-activity-ocr
[playnite11]: https://api.playnite.link/docs/wpfdevel11/manual/intro.html
[psn42]: https://github.com/XenorPLxx/playnite-library-psn/issues/42
[psn44]: https://github.com/XenorPLxx/playnite-library-psn/issues/44
[xbox499]: https://github.com/JosefNemec/PlayniteExtensions/issues/499
[vestigo]: https://github.com/cmgfender/playtracker
[playroom]: https://github.com/HexGuardSec/playroom-selfhosted
[vgtracker]: https://github.com/ashstancill/VGTracker
[igdb-docs]: https://api-docs.igdb.com/
[twitch-dsa]: https://legal.twitch.com/legal/developer-agreement/
