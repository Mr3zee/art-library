package io.github.mr3zee.artlibrary.api.export

import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import kotlin.time.Instant
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

/** @property name the path in the ZIP file. It has no text of a user. */
class ArchiveFile(val name: String, val text: String)

/** The JSON of the archive: a list is always present, and a value that nobody set is absent. */
val archiveJson = Json {
    encodeDefaults = true
    explicitNulls = false
}

/**
 * Makes the files of one export, for the server and for the demo. Call [account], then [room] for each room in its order, then [end]. The caller
 * writes the pictures.
 *
 * It decides what is in an export. It gets only answers that the owner of the session gets, and the pictures that the owner uploaded.
 *
 * @param uploads the uploaded pictures by [RecordCover.key], with the name of the file in the archive. No other picture is in it.
 * @param software the version of the software of the instance
 */
class Archive(
    private val request: ExportRequest,
    private val uploads: Map<String, String>,
    private val software: String,
    private val now: Instant,
) {
    private val history = HistoryFile()
    private val rooms = mutableListOf<ArchiveRoomFile>()

    fun account(account: Account, sharing: SharingSettings): ArchiveFile {
        val switches = sharing.switches
        return json(
            "account.json",
            ArchiveAccount(
                userName = account.userName,
                displayName = account.displayName,
                friendsSee = ArchiveSharing(
                    ratings = switches.showRatings,
                    dates = switches.showDates,
                    reviews = switches.showReviews,
                    wishlist = switches.showWishlist,
                    progress = switches.showProgress,
                ),
                rooms = sharing.wings.map { ArchiveRoomSharing(it.wing, it.isShared) },
            ),
        )
    }

    /** @param keys the keys of the films, the series, and the games at outside sources, by the ID of the record */
    fun room(library: Library, keys: Map<String, List<ArchiveKey>>): List<ArchiveFile> {
        val shown = if (request.privateNotes) library else library.withoutPrivateNotes()
        val room = shown.toArchive(records(library.editions, library.records, keys))
        val file = json("rooms/${room.wing.name.lowercase()}.json", room)
        rooms += ArchiveRoomFile(room.wing, file.name, room.items.size)
        history.add(room)
        return listOf(file) + room.itemFiles() + listOfNotNull(room.seasonFile())
    }

    /** @param books the ones that the owner typed by hand, and that are in no room. [media] are the films, the series, and the games. */
    fun end(books: List<BookEdition>, media: List<MediaRecord>): List<ArchiveFile> = listOf(
        history.toFile(),
        json("records-without-item.json", ArchiveLooseRecords(records(books, media, keys = emptyMap()))),
        ArchiveFile("schema.json", archiveSchema()),
        ArchiveFile("README.txt", ARCHIVE_README),
        // The last one, see its comment.
        json(
            "manifest.json",
            ArchiveManifest(ARCHIVE_FORMAT, ARCHIVE_VERSION, software, now, ArchiveOptions(request.privateNotes), rooms, uploads.size),
        ),
    )

    private fun records(books: List<BookEdition>, media: List<MediaRecord>, keys: Map<String, List<ArchiveKey>>): List<ArchiveRecord> =
        books.map { it.toArchive(::coverOf) } + media.map { it.toArchive(keys[it.id].orEmpty(), ::coverOf) }

    private fun coverOf(cover: RecordCover?): ArchiveCover? {
        val file = uploads[cover?.key] ?: return null
        return cover?.let { ArchiveCover(file, it.width, it.height, it.dominantColors) }
    }

    private inline fun <reified T> json(name: String, value: T) = ArchiveFile(name, archiveJson.encodeToString(value))
}

/** The name of the ZIP file. It has no name of the user, because people send such files to others. */
fun archiveName(now: Instant): String = "art-library-${now.toString().substringBefore('T')}.zip"

private const val ARCHIVE_README = """Your library
============

This is a copy of everything that you have in your library.

account.json                 Your names, what your friends see, and the order of your rooms
rooms/                       One file for each room: the shelves, the wishlist, the crate, your own statuses, the old
                             labels, and each item with its history, ratings, reviews, copies, and crossed-out lines
records-without-item.json    What you typed by hand, and what is in no room any more
covers/                      The pictures that you uploaded
csv/                         The same for a spreadsheet: one file for each kind of item, history.csv with each read,
                             showing, and play, and seasons.csv. They don't have the crossed-out lines and the labels.
schema.json                  The description of the JSON files, as a JSON Schema
manifest.json                The version of the format, the date, and your options. It is the last file: without it,
                             the copy isn't complete.

What isn't here:
- Your password and your sessions
- Your friends, and pictures that you copied from them
- Pictures and descriptions from outside catalogs. The files have the keys, so another library can find them again.
- Your private notes, when you left them out. manifest.json says it.

In the JSON files, a rating is a number of quarters: 33 is 8.25. In the CSV files, a text that starts with =, +, -,
or @ has a ' before it, so that no spreadsheet runs it.
"""
