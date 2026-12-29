package io.github.mr3zee.artlibrary.api.export

import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import kotlin.time.Instant
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.serializer

/** A file of the archive. Its content is made only when somebody writes it, because the text of a room can have 60 MB. */
sealed interface ArchiveFile {
    /** The path in the ZIP file. It has no text of a user. */
    val name: String

    fun text(): String
}

class JsonFile<T> internal constructor(override val name: String, val serializer: KSerializer<T>, val value: T) : ArchiveFile {
    override fun text(): String = archiveJson.encodeToString(serializer, value)
}

class TextFile internal constructor(override val name: String, val parts: Sequence<String>) : ArchiveFile {
    override fun text(): String = parts.joinToString("")
}

/** The JSON of the archive: a list is always present, and a value that nobody set is absent. */
val archiveJson = Json {
    encodeDefaults = true
    explicitNulls = false
}

/**
 * Makes the files of one export, for the server and for the demo. Call [account], then [room] for each room in its order, then [end]. The caller
 * writes the pictures, the file [HISTORY_FILE] from [historyStart] and [history], and the file [IMPORTS_FILE] from [importsStart], [importedBook], and
 * [IMPORTS_END].
 *
 * It decides what is in an export. It gets only answers that the owner of the session gets, and the pictures that the owner uploaded or copied from a friend.
 *
 * @param uploads these pictures by [RecordCover.key], with the name of the file in the archive. No other picture is in it.
 * @param software the version of the software of the instance
 */
class Archive(
    private val request: ExportRequest,
    private val uploads: Map<String, String>,
    private val software: String,
    private val now: Instant,
) {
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
        val room = archiveRoom(library, keys)
        val file = json("rooms/${room.wing.name.lowercase()}.json", room)
        rooms += ArchiveRoomFile(room.wing, file.name, room.items.size)
        return listOf(file) + room.itemFiles() + listOfNotNull(room.seasonFile())
    }

    /** The part of a room in [HISTORY_FILE], after [historyStart]. The file has all rooms, so a room must not stay in the memory for it. */
    fun history(library: Library): Sequence<String> = archiveRoom(library, keys = emptyMap()).historyRows()

    /** The start of [IMPORTS_FILE], up to the first book. The books of an account can have many reviews, so they must not be in the memory together. */
    fun importsStart(runs: List<ArchiveImportRun>): String = archiveJson.encodeToString(ArchiveImports(runs, books = emptyList())).removeSuffix(IMPORTS_END)

    fun importedBook(book: ArchiveImportedBook, isFirst: Boolean): String {
        val shown = if (request.privateNotes) book else book.withoutPrivateNotes()
        return (if (isFirst) "" else ",") + archiveJson.encodeToString(shown)
    }

    private fun archiveRoom(library: Library, keys: Map<String, List<ArchiveKey>>): ArchiveRoom {
        val shown = if (request.privateNotes) library else library.withoutPrivateNotes()
        return shown.toArchive(records(library.editions, library.records, keys))
    }

    /** @param books the ones that the owner typed by hand, and that are in no room. [media] are the films, the series, and the games. */
    fun end(books: List<BookEdition>, media: List<MediaRecord>): List<ArchiveFile> = listOf(
        json("records-without-item.json", ArchiveLooseRecords(records(books, media, keys = emptyMap()))),
        TextFile("schema.json", sequenceOf(archiveSchema())),
        TextFile("README.txt", sequenceOf(ARCHIVE_README)),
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

    private inline fun <reified T> json(name: String, value: T) = JsonFile(name, serializer<T>(), value)
}

const val HISTORY_FILE = "csv/history.csv"

fun historyStart(): String = csvStart(historyColumns)

const val IMPORTS_FILE = "imports.json"

const val IMPORTS_END = "]}"

/** The name of the ZIP file. It has no name of the user, because people send such files to others. */
fun archiveName(now: Instant): String = "art-library-${now.toString().substringBefore('T')}.zip"

private const val ARCHIVE_README = """Your library
============

This is a copy of everything that you have in your library.

account.json                 Your names, what your friends see, and the order of your rooms
rooms/                       One file for each room: the shelves, the wishlist, the crate, your own statuses, the old
                             labels, the lists of new books that wait for a place, and each item with its history,
                             ratings, reviews, copies, and crossed-out lines
records-without-item.json    What you typed by hand, and what is in no room any more
imports.json                 The files that you imported from other book services, and each book in them, also the ones
                             that are in no room
covers/                      The pictures that you uploaded, and the covers of books that you copied from a friend
csv/                         The same for a spreadsheet: one file for each kind of item, history.csv with each read,
                             showing, and play, and seasons.csv. They don't have the crossed-out lines, the labels,
                             and the lists that wait.
schema.json                  The description of the JSON files, as a JSON Schema
manifest.json                The version of the format, the date, and your options. It is the last file: without it,
                             the copy isn't complete.

What isn't here:
- Your password and your sessions
- Your friends
- Pictures and descriptions from outside catalogs. The files have the keys, so another library can find them again.
- Your private notes, when you left them out. manifest.json says it.

In the JSON files, a rating is a number of quarters: 33 is 8.25. In the CSV files, a text that starts with =, +, -,
or @ has a ' before it, so that no spreadsheet runs it.
"""
