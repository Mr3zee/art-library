package io.github.mr3zee.artlibrary.api.export

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.CoverCrops
import io.github.mr3zee.artlibrary.api.library.FrontCrop
import io.github.mr3zee.artlibrary.api.library.CratedBook
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.CutStatus
import io.github.mr3zee.artlibrary.api.library.Delivery
import io.github.mr3zee.artlibrary.api.library.DeliveryLine
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.DeliverySource
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.OldShelf
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.SeasonProgress
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.GamePart
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.time.Instant

/**
 * One library for each room, which together have a value in each property of the API. `ArchiveCompletenessTest` fails when a property has none. The
 * numbers and the texts are different from each other, so that a test finds each one in the files.
 */
internal object FullLibrary {
    private val day = Instant.parse("2024-05-06T07:08:09Z")

    val coverKeys = listOf("a1", "b2", "c3", "d4").map { it.repeat(32) }

    private fun cover(index: Int) = RecordCover(coverKeys[index], "/cover/$index", 500 + index, 700 + index, listOf("#00000$index", "#11111$index"))

    val books = Library(
        wing = Wing.BOOKS,
        shelves = listOf(Shelf("shelf-1", "Novels", listOf("book-1", "book-2"), handOrder = listOf("book-2", "book-1"))),
        cart = listOf("book-3"),
        cartTrays = listOf(1007),
        items = listOf(
            LibraryItem(
                id = "book-1",
                kind = ItemKind.BOOK,
                recordId = "edition-1",
                place = ItemPlace.OnShelf("shelf-1"),
                status = StatusRef.Custom("status-1"),
                format = BookFormat.EBOOK,
                reads = listOf(
                    Experience("read-1", "2021-03-04", ratingQuarters = 33, review = "=SUM(1), \"good\"\nand long"),
                    Experience("read-2", "2019"),
                ),
                addedAt = day,
                hidden = true,
                privateNotes = "secret of the book",
                crossedOut = listOf(
                    CrossedOutLine("line-1", CrossedOutKind.READ, "2018-01", 21, "an old review", readsAbove = 1),
                    CrossedOutLine("line-2", CrossedOutKind.OPINION, ratingQuarters = 22, text = "an old opinion"),
                    CrossedOutLine("line-3", CrossedOutKind.NOTES, text = "secret that is crossed out"),
                ),
                faceOut = true,
                coverCrops = CoverCrops(
                    "cover-1", CoverCrop(1001, 1002, 1003), CoverCrop(1004, 1005, 1006), CoverCrop(1007, 1008, 1009), FrontCrop(1010, 1011, 1012),
                ),
            ),
            LibraryItem(
                id = "book-2",
                kind = ItemKind.BOOK,
                recordId = "edition-2",
                place = ItemPlace.OnShelf("shelf-1"),
                status = StatusRef.BuiltIn(BuiltInStatus.DROPPED),
                addedAt = day,
                opinion = Opinion(ratingQuarters = 9, review = "Not for me"),
                stackId = "stack-1",
            ),
            LibraryItem("book-3", ItemKind.BOOK, "edition-3", ItemPlace.Cart, addedAt = day),
        ),
        customStatuses = listOf(CustomStatus("status-1", "Lent to a friend", "#abcdef")),
        editions = listOf(
            BookEdition(
                id = "edition-1",
                title = "Typed, by hand",
                subtitle = "A subtitle",
                authors = listOf("First Author", "Second Author"),
                publisher = "A Publisher",
                publishDate = "1999-12",
                pageCount = 321,
                language = "fin",
                heightMm = 211,
                widthMm = 131,
                thicknessMm = 29,
                isbn10 = "0140328726",
                isbn13 = "9780140328721",
                cover = cover(0),
                source = BookSource.MANUAL,
                sourceKey = "manual-key",
            ),
            BookEdition(
                id = "edition-2",
                title = "From a source",
                authors = listOf("Third Author"),
                publisher = "Borrowed publisher",
                pageCount = 777,
                isbn13 = "9780261103573",
                cover = RecordCover("e5".repeat(32), "/source", 1, 2, emptyList()),
                source = BookSource.OPEN_LIBRARY,
                sourceKey = "OL123M",
            ),
            BookEdition(id = "edition-3", title = "+Wanted", source = BookSource.GOOGLE_BOOKS, sourceKey = "google-key"),
        ),
        revision = 987_654,
        accountId = "account-1",
        crate = listOf(
            CratedBook(
                LibraryItem("book-4", ItemKind.BOOK, "edition-2", ItemPlace.Crate, addedAt = day, privateNotes = "secret in the crate"),
                from = ItemTarget(ItemPlace.OnShelf("shelf-1"), index = 61),
            ),
            CratedBook(LibraryItem("book-5", ItemKind.BOOK, "edition-3", ItemPlace.Crate, addedAt = day), from = ItemTarget(ItemPlace.Cart, index = 0)),
        ),
        oldShelves = listOf(OldShelf("old-shelf-1", "Old novels", listOf("book-2"), index = 62)),
        cutStatuses = listOf(CutStatus("cut-1", "Old status", "#fedcba", listOf("book-3"))),
        deliveries = listOf(
            Delivery(
                "delivery-1", DeliverySource.LIST, ready = true, createdAt = day,
                lines = listOf(
                    DeliveryLine("waiting-1", "978-0-14-032872-1", DeliveryLineState.TAKEN, ItemKind.BOOK, "edition-1", itemId = "book-1"),
                    DeliveryLine("waiting-2", "9780306406157", DeliveryLineState.NOT_FOUND),
                ),
            ),
        ),
    )

    val video = Library(
        wing = Wing.VIDEO,
        shelves = listOf(Shelf("shelf-2", "Screen", listOf("film-1", "series-1", "film-2"))),
        cart = emptyList(),
        items = listOf(
            LibraryItem(
                id = "film-1",
                kind = ItemKind.FILM,
                recordId = "record-1",
                place = ItemPlace.OnShelf("shelf-2"),
                status = StatusRef.BuiltIn(BuiltInStatus.FINISHED),
                reads = listOf(Experience("show-1", "2022-02-02", 36, "Loud", venue = Venue.CINEMA)),
                addedAt = day,
                holdings = listOf(Holding.Video(VideoMedium.BLU_RAY), Holding.Video(VideoMedium.VHS)),
            ),
            LibraryItem(
                id = "series-1",
                kind = ItemKind.SERIES,
                recordId = "record-2",
                place = ItemPlace.OnShelf("shelf-2"),
                status = StatusRef.BuiltIn(BuiltInStatus.WAITING),
                reads = listOf(Experience("show-2", "2023-03", 37, "A strong start", season = 1, venue = Venue.HOME)),
                addedAt = day,
                crossedOut = listOf(
                    CrossedOutLine("line-4", CrossedOutKind.READ, "2020", 23, "an old showing", season = 2, venue = Venue.ELSEWHERE),
                    CrossedOutLine("line-5", CrossedOutKind.NOTES, text = "secret of a season, crossed out", season = 2),
                ),
                seasons = listOf(
                    SeasonProgress(1, episodes = 8, opinion = Opinion(13, "Slow"), privateNotes = "secret of season 1"),
                    SeasonProgress(2, privateNotes = "secret of season 2"),
                ),
            ),
            LibraryItem("film-2", ItemKind.FILM, "record-4", ItemPlace.OnShelf("shelf-2"), StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED), addedAt = day),
        ),
        customStatuses = emptyList(),
        editions = emptyList(),
        revision = 2,
        records = listOf(
            MediaRecord("record-1", "A Film", "Un film", "fra", 1971, cover(1), manual = true, RecordDetails.Film(listOf("A Director"), 142)),
            MediaRecord(
                "record-2", "A Series", year = 2001, cover = cover(2), manual = true,
                details = RecordDetails.Series(listOf("A Creator"), listOf(Season(1, "The beginning", 12, 2002), Season(2, episodes = 14, year = 2003))),
            ),
            MediaRecord(
                "record-4", "A Film of a source", "Borrowed title", "swe", 1984, RecordCover("f6".repeat(32), "/source", 1, 2, emptyList()),
                details = RecordDetails.Film(listOf("Another Director"), runtimeMinutes = 888),
            ),
        ),
    )

    private val ownEdition = GameEdition(GamePlatform.OTHER, GameCase.entries.first { it != GameCase.DIGITAL }, OwnPlatform("My machine", "MYM"))

    val games = Library(
        wing = Wing.GAMES,
        shelves = listOf(Shelf("shelf-3", "Play", listOf("game-1"))),
        cart = emptyList(),
        items = listOf(
            LibraryItem(
                id = "game-1",
                kind = ItemKind.GAME,
                recordId = "record-3",
                place = ItemPlace.OnShelf("shelf-3"),
                status = StatusRef.BuiltIn(BuiltInStatus.ENDLESS),
                reads = listOf(Experience("play-1", "2024-01-05", 38, "Again!", extent = PlayExtent.EVERYTHING, minutes = 1234)),
                addedAt = day,
                crossedOut = listOf(CrossedOutLine("line-6", CrossedOutKind.READ, extent = PlayExtent.STORY, minutes = 567)),
                edition = GameCopy(ownEdition),
                holdings = listOf(Holding.Game(GameCopy(GameEdition(GamePlatform.PC, GameCase.DIGITAL), GameStore.STEAM))),
                ownTotalMinutes = 4321,
            ),
        ),
        customStatuses = emptyList(),
        editions = emptyList(),
        revision = 3,
        records = listOf(
            MediaRecord(
                "record-3", "A Game", year = 1995, cover = cover(3), manual = true,
                details = RecordDetails.Game(
                    listOf("A Developer"), listOf("A Game Publisher"), listOf(ownEdition), listOf(GamePart("The Addition", GamePartKind.entries.first())),
                ),
            ),
        ),
    )

    val all = listOf(books, video, games)

    val uploads = coverKeys.associateWith { "covers/$it.jpg" }

    /** Each file of the export of these rooms by its name. */
    private val importedFacts = ArchiveImportedFacts(
        "Imported", listOf("Ida Fenn"), "Plum Press", 312, 2015, 1998, "Paperback", "9780000000019", ArchiveImportPlace.SHELF, BuiltInStatus.FINISHED,
        "someday", BookFormat.PAPER, listOf(ArchiveSourceShelf("poetry", 1)), listOf(ArchiveImportedRead("2020-10-25", 32, "Good")),
        ArchiveOpinion(30, "Fine"), "secret import", 2, listOf(ArchiveImportMark.MORE_READS, ArchiveImportMark.PRIVATE_NOTES_TOO_LONG),
        ArchiveOriginalValues("0000000019", "9780000000019", "4", "2020/10/25", "read"),
    )

    val imports = ArchiveImports(
        listOf(
            ArchiveImportRun(
                ArchiveImportSource.GOODREADS, day, day, ArchiveImportResult.COMPLETE, new = 2, changed = 0, equal = 0,
                listOf(ArchiveSkippedRow(3, ArchiveRowProblem.NO_ID)), encodingIsAGuess = false,
            ),
        ),
        listOf(
            ArchiveImportedBook(
                ArchiveImportSource.GOODREADS, "101", ArchiveImportState.PLACED, importedFacts, importedFacts.copy(privateNotes = "secret change"),
            ),
            ArchiveImportedBook(ArchiveImportSource.GOODREADS, "102", ArchiveImportState.MATCHING, importedFacts.copy(privateNotes = null, marks = emptyList())),
        ),
    )

    fun export(privateNotes: Boolean, libraries: List<Library> = all, imports: ArchiveImports = this.imports): Map<String, String> {
        val archive = Archive(ExportRequest(privateNotes), uploads, software = "1.2.3", now = day)
        val keys = mapOf("record-4" to listOf(ArchiveKey("tmdb", "4242")))
        val files = libraries.flatMap { archive.room(it, keys) }.map { it.name to it.text() } +
            (HISTORY_FILE to historyStart() + libraries.flatMap(archive::history).joinToString("")) +
            (IMPORTS_FILE to archive.importsStart(imports.runs) +
                imports.books.withIndex().joinToString("") { (index, book) -> archive.importedBook(book, isFirst = index == 0) } + IMPORTS_END) +
            archive.end(emptyList(), emptyList()).map { it.name to it.text() }
        return files.toMap().also { check(it.size == files.size) }
    }
}
