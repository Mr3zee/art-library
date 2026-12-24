# The texts of the app

`en-US.json` has the texts that the user reads or hears. `notes.json` has a note for the translator of each one. The design is in [docs/i18n.md](../../docs/i18n.md).

## Add a text

1. Add a name and a text to `en-US.json`, beside the texts of the same object.
2. Add a note with the same name to `notes.json`.
3. In the web app, call `t('desk.card.invite.until', { day })` of `web/src/texts/texts.ts`. The editor shows the English text at the name, and the compiler
   checks the name and the parameters. The dev server sees a change of the JSON. Without it, run `pnpm messages` in `web/`.
4. In a view model, start the name with `client.` and return `ClientMessages.cardNameChanged()`. The app writes it with `say(view.note)`. After a
   change, run `pnpm kotlin` in `web/`.

## Names

- An object, a part, and a role: `desk.card.title`, `desk.card.invite.until`. Only small letters, digits, hyphens, and dots.
- A text that only a screen reader says ends with `.spoken`. When an object has a visible and a spoken text, they have two names.
- Two places with the same English words have two names, except when they are always the same thing. Another language can need two words.
- When the text changes and the meaning stays, the name stays.
- A movie is watched and a book is read, so each kind of item has its own message. There is no parameter for the word "book".

## Syntax

The syntax is a part of [ICU MessageFormat](https://unicode-org.github.io/icu/userguide/format_parse/messages/):

| Form | Example | The code gives |
|---|---|---|
| Text | `Leave it` | – |
| Parameter | `Welcome, {name}.` | A text. A date is a finished text from `writeDate` or `writeDay`. |
| Number | `at most {max, number} characters` | A number. It gets the marks of the region. |
| Plural | `{count, plural, one {# line} other {# lines}}` | A number. `#` is the number, and `=0 {No lines}` is for exactly 0. |
| Choice | `{side, select, front {Turn it over} other {Turn it back}}` | One of the names. Not for a message of a view model. |

- A plural or a choice can't contain another one. Write two messages.
- Write the complete sentence. Don't join a sentence from two messages.
- `date`, `time`, `selectordinal`, `offset`, styles of numbers, and tags stop the build with a sentence that says why.
- A text with `{`, `}`, or `<` needs the quotes of ICU: `'{'`.

## Notes

A note says where the text is and what it means. It explains each parameter with its name in braces: "{name} is the name of the reader." The build checks this. Also write the
limit of a small object, for example "At most 16 letters", and explain a word with two meanings.

## The checks

| Check | Where |
|---|---|
| Names, notes, syntax, plural forms | The build of the web app, and `web/scripts/catalog.test.ts` |
| No text in the code of the web app | `pnpm lint`. `web/eslint-suppressions.json` has the number of texts that each file still has. A new text fails, and fewer texts fail too, until `pnpm lint:shrink` writes the new number. |
| No text in the Kotlin code | `TextRulesTest` in `shared/client`, with the numbers in `kotlin-sentences.txt` |
| The papers have space for longer texts | `web/scale/language.spec.ts`, in the test language. Look at it with `?language=test` in the address of the dev server. |
