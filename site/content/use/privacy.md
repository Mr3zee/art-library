---
title: Privacy in plain words
short: Privacy
description: After this page, you know what your library stores, and what leaves it.
---

Your data is on the computer that runs your library, and nowhere else. The people who make Art Library get nothing from it: no statistics, no error reports, no e-mail address.

## What your library stores

- Your user name, the name that you wrote on your card, and when you joined. Your password is stored only in a form that nobody can turn back into the password.
- Your books, shelves, statuses, reads, ratings, reviews, wishlist, and private notes.
- The pictures of the covers.
- A session for each browser in which you are signed in.

Your browser keeps one cookie, for the sign-in. It also remembers your choice for sounds and motion, and the room that you had open. There is no other cookie and no tracking.

## What leaves your library

**A search for a book.** When you write an ISBN, a title, or an author in the card catalog, your library asks Open Library for it. If your administrator set it up, it also asks Google Books. Your library also gets the pictures of the covers there.

These services see the words that you search and the address of your library's computer. They don't see your name, your own address, or your other books. Your browser never talks to them.

**Nothing else.** The only other contact is with the libraries of your friends, and only when the administrator turned it on and you have a friend there. See [Friends](friends.md).

The printed card in the desk drawer has a link to the list of changes. It opens another website, but only when you press it.

## What the administrator can see

The administrator sees which accounts exist: the user names, the names, and when they were made. They can turn an account off, delete it, and make a link for a new password. The library shows them no books and no friends of yours.

But they own the computer. A person with access to the computer or to a backup can read everything in the database, private notes included. This is the same with every service on the internet. Here, you most likely know the person.

> [!NOTE]
> Write private notes as you write in a paper notebook at home: private, but not in a safe.

## Take your data with you

The library can make a copy of everything that you have in it. The copy is one ZIP file. The room has no object for it yet, so it needs [a command in a terminal](../run/accounts.md#a-copy-of-your-own-data). If you can't use one, ask your administrator for help. The command needs your password, so type it yourself.

| In the ZIP file | Content |
|---|---|
| `account.json` | Your user name, your name, and what your friends see |
| `rooms` | Your shelves, wishlist, crate, own statuses, old labels, and each book with its reads, ratings, reviews, private notes, and crossed-out lines, as JSON |
| `csv` | Your books and your reads as tables for a spreadsheet, without the crossed-out lines and the old labels |
| `covers` | The pictures that you glued to your cards |
| `imports.json` | The books of the files that you imported from another book service, also the ones that you didn't put on a shelf |
| `records-without-item.json` | Books that you wrote by hand and don't have any more |
| `README.txt`, `schema.json`, `manifest.json` | The description of the files. `manifest.json` is the last file: without it, the copy isn't complete. |

You can leave out all private notes, for example when you give the copy to somebody.

These things are not in the copy: your password, your friends, and the descriptions and pictures from the book catalogs. The copy has the ISBN of each book from a catalog, so another library can find these again.

| Limit | Value |
|---|---|
| Your copies | One start in a minute |
| Copies of all readers at the same time | 2 |
| Your own pictures together | 4 GiB |
| Time for one copy | 30 minutes |

An instance can't read such a copy back in yet.

## Delete your data

To delete a single book, put it into the crate, and then [empty the crate](room.md#empty-the-crate). To delete your complete account, ask your administrator. Old backups keep your data until the administrator deletes them.
