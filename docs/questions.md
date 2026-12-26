# Questions for the stakeholder

The coordinator adds a question here when the stakeholder isn't available. Each question has the default that the
work uses until the stakeholder answers. An answer becomes a row in the [decision log](DECISIONS.md), and the
question leaves this list.

| ID | Question | Default in use | Asked |
|---|---|---|---|
| Q-085 | The export has CSV files for books, films, series, games, seasons, and the history. Which columns do they have? As built, the app's own readable columns, with each value as the app has it (a rating of 8.25 stays 8.25). The alternative is the formats of Goodreads and Letterboxd, which other services read, and which lose data: 8.25 becomes 4 stars. | The app's own columns. An export in another service's format is a part of the later work on imports. | 2026-12-26 |
| Q-086 | A record that you typed by hand and that is in no room any more (you gave the item away): is it in the export? As built, yes, in its own file. | Yes. You entered it. | 2026-12-26 |
| Q-087 | You copied a book from a friend, and the copy has the friend's cover. As built, the export has the text of the copied book, and it doesn't have that cover, because the picture is the friend's upload. Should the export have the cover too? | No, as built. | 2026-12-26 |
| Q-088 | The limits of the export: one start in a minute for a reader, two exports at the same time for an instance, at most 4 GiB of covers, and at most 30 minutes. Are they right? The alternative is stricter, for example one export a day. | As built. | 2026-12-26 |
| Q-089 | A small cover of a friend's item fails on its way from the friend's instance. As built, your browser gets the status 200 and then the connection ends, and a test of the privacy rules checks exactly this. Since the fix of the lost buffers, the gateway knows of the failure before it starts the answer, so it can send a normal error in place of a broken answer. Should it? The change touches a test of the security review. | No change, until you review that test. | 2026-12-26 |
| Q-090 | The page "Only for you" lists hidden items of all rooms. The line of a series says "Series, 1990–2002" under its title. The line of a film has the director and the year, and the line of a book has its authors. Should a series have its creator and its first year, as a film has? | "Series" and the years, as built. | 2026-12-26 |
| Q-091 | On the page "Only for you", each list has the name of its room above it. A reader with one room sees the name of this room too. Should the name be left out for one room? | The name stays, so that the page is the same for each reader. | 2026-12-26 |
