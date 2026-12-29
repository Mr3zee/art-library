package io.github.mr3zee.artlibrary.api.export

import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.WingSharing
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Instant
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

class ArchiveTest {
    private val now = Instant.parse("2024-05-06T07:08:09Z")
    private val files = FullLibrary.export(privateNotes = true)

    private fun room(name: String, from: Map<String, String> = files): ArchiveRoom = Json.decodeFromString(from.getValue("rooms/$name.json"))

    private fun account(): ArchiveFile = Archive(ExportRequest(true), emptyMap(), "1", now).account(
        Account("account-1", "ann", "Ann", passwordLinkUsedAt = now),
        SharingSettings(
            SharingSwitches(showRatings = true, showDates = false, showReviews = true, showWishlist = false, showProgress = true),
            reviewed = true, wings = listOf(WingSharing(Wing.GAMES, false), WingSharing(Wing.BOOKS, true)), reviewCount = 7,
        ),
    )

    @Test
    fun hasAFileForEachRoomAndKind() {
        assertEquals(
            listOf(
                "rooms/books.json", "csv/books.csv", "rooms/video.json", "csv/films.csv", "csv/series.csv", "csv/seasons.csv", "rooms/games.json",
                "csv/games.csv", "csv/history.csv", "imports.json", "records-without-item.json", "schema.json", "README.txt", "manifest.json",
            ),
            files.keys.toList(),
        )
        val onlyGames = FullLibrary.export(privateNotes = true, listOf(FullLibrary.games)).keys
        assertTrue(onlyGames.none { "books" in it || "film" in it || "series" in it || "season" in it }, "$onlyGames")
    }

    /** A reader sees from the missing manifest that the archive isn't complete. */
    @Test
    fun manifestIsTheLastFile() {
        val manifest = Json.decodeFromString<ArchiveManifest>(files.getValue("manifest.json"))
        assertEquals("manifest.json", files.keys.last())
        assertEquals(
            ArchiveManifest(
                "art-library-export", 1, "1.2.3", now, ArchiveOptions(privateNotes = true),
                listOf(
                    ArchiveRoomFile(Wing.BOOKS, "rooms/books.json", 5),
                    ArchiveRoomFile(Wing.VIDEO, "rooms/video.json", 3),
                    ArchiveRoomFile(Wing.GAMES, "rooms/games.json", 1),
                ),
                covers = 4,
            ),
            manifest,
        )
    }

    @Test
    fun accountHasNoDataOfTheInstance() {
        val expected = """{"userName":"ann","displayName":"Ann","friendsSee":{"ratings":true,"dates":false,"reviews":true,"wishlist":false,""" +
            """"progress":true},"rooms":[{"wing":"GAMES","friendsSeeIt":false},{"wing":"BOOKS","friendsSeeIt":true}]}"""
        assertEquals(expected, account().text())
    }

    /** The types here are strict: a property that they don't know is an error. The schema is for other programs. */
    @Test
    fun eachFileFollowsTheSchema() {
        val schema = Json.parseToJsonElement(files.getValue("schema.json")).jsonObject
        val types = schema.getValue("files").jsonObject
        val checked = (files + ("account.json" to account().text())).filterKeys { it.endsWith(".json") && it != "schema.json" }
        assertEquals(7, checked.size)
        for ((name, text) in checked) {
            val type = types.getValue(if (name.startsWith("rooms/")) "rooms/*.json" else name)
            Validator(schema.getValue("\$defs").jsonObject).check(name, type.jsonObject, Json.parseToJsonElement(text))
        }
        for (name in listOf("books", "video", "games")) assertEquals(files["rooms/$name.json"], archiveJson.encodeToString(room(name)))
    }

    /** The server writes the file in parts. */
    @Test
    fun thePartsOfTheImportsAreOneFile() {
        assertEquals(archiveJson.encodeToString(FullLibrary.imports), files["imports.json"])
        val none = ArchiveImports(emptyList(), emptyList())
        assertEquals(archiveJson.encodeToString(none), FullLibrary.export(privateNotes = true, imports = none)["imports.json"])
    }

    /** Knows only what `archiveSchema` writes. */
    private class Validator(private val definitions: JsonObject) {
        fun check(path: String, schema: JsonObject, value: JsonElement) {
            schema["\$ref"]?.let { return check(path, definitions.getValue(it.jsonPrimitive.content.substringAfterLast('/')).jsonObject, value) }
            val type = schema.getValue("type").jsonPrimitive.content
            when (type) {
                "object" -> {
                    val properties = schema.getValue("properties").jsonObject
                    val actual = value.jsonObject
                    assertEquals(emptySet(), actual.keys - properties.keys, "Unknown properties of $path")
                    assertEquals(emptyList(), schema.getValue("required").jsonArray.map { it.jsonPrimitive.content } - actual.keys, "Missing in $path")
                    for ((name, child) in actual) check("$path/$name", properties.getValue(name).jsonObject, child)
                }

                "array" -> value.jsonArray.forEachIndexed { index, child -> check("$path/$index", schema.getValue("items").jsonObject, child) }
                "string" -> {
                    assertTrue(value.jsonPrimitive.isString, path)
                    (schema["enum"] as? JsonArray)?.let { assertTrue(value in it, "$path is $value") }
                }

                "integer" -> assertNotNull((value as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull, path)
                "boolean" -> assertNotNull((value as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull, path)
                else -> error("The test doesn't know the type $type.")
            }
        }
    }

    /**
     * P-147: an export without private notes is the export of a library that never had one. Only the option in the manifest differs.
     */
    @Test
    fun withoutPrivateNotesIsAsIfThereWereNone() {
        val neverHadNotes = FullLibrary.all.map { library ->
            library.copy(
                items = library.items.map { item ->
                    item.copy(
                        privateNotes = null,
                        crossedOut = item.crossedOut.filter { it.kind != CrossedOutKind.NOTES },
                        // Season 2 has only a note.
                        seasons = item.seasons.filter { it.season != 2 }.map { it.copy(privateNotes = null) },
                    )
                },
                crate = library.crate.map { it.copy(item = it.item.copy(privateNotes = null)) },
            )
        }
        val without = FullLibrary.export(privateNotes = false)
        fun ArchiveImportedFacts.neverHadNotes() = copy(privateNotes = null, marks = marks.filter { it != ArchiveImportMark.PRIVATE_NOTES_TOO_LONG })
        val books = FullLibrary.imports.books.map { it.copy(facts = it.facts.neverHadNotes(), newFacts = it.newFacts?.neverHadNotes()) }
        val expected = FullLibrary.export(privateNotes = true, neverHadNotes, FullLibrary.imports.copy(books = books))
        assertEquals(expected - "manifest.json", without - "manifest.json")
        assertEquals(expected.getValue("manifest.json").replace("\"privateNotes\":true", "\"privateNotes\":false"), without["manifest.json"])

        assertTrue(without.values.none { "secret" in it })
        assertEquals(
            setOf("rooms/books.json", "rooms/video.json", "csv/books.csv", "csv/seasons.csv", "imports.json"), files.filterValues { "secret" in it }.keys,
            "The fixture needs a private note in each file that can have one.",
        )
    }

    /** `docs/media-services.md`: the export gives no data of a source away. */
    @Test
    fun recordOfASourceHasOnlyWhatNamesIt() {
        val expectedBook = ArchiveRecord(
            id = "edition-2", kind = ItemKind.BOOK, typedByHand = false, keys = listOf(ArchiveKey("open_library", "OL123M")), title = "From a source",
            people = listOf("Third Author"), publishers = emptyList(), book = ArchiveBook(isbn13 = "9780261103573"),
        )
        val expectedFilm = ArchiveRecord(
            id = "record-4", kind = ItemKind.FILM, typedByHand = false, keys = listOf(ArchiveKey("tmdb", "4242")), title = "A Film of a source",
            people = listOf("Another Director"), published = "1984", publishers = emptyList(),
        )
        assertEquals(expectedBook, room("books").records.single { it.id == "edition-2" })
        assertEquals(expectedFilm, room("video").records.single { it.id == "record-4" })
        assertTrue(files.values.none { "Borrowed" in it || "888" in it || "e5e5" in it || "f6f6" in it })
    }

    @Test
    fun onlyOwnUploadsHaveAPicture() {
        assertEquals("covers/${FullLibrary.coverKeys[0]}.jpg", room("books").records.first { it.id == "edition-1" }.cover?.file)
        assertNull(room("books").records.first { it.id == "edition-2" }.cover)
    }

    @Test
    fun historyFileHasARowForEachLine() {
        val rows = files.getValue("csv/history.csv").split("\r\n")
        assertEquals("\uFEFFKind,Title,By,Season,Date,Rating,Review,Place,Story or everything,Minutes", rows.first())
        assertEquals("Book,\"Typed, by hand\",First Author; Second Author,,2021-03-04,8.25,\"'=SUM(1), \"\"good\"\"\nand long\",,,", rows[1])
        assertEquals("Book,\"Typed, by hand\",First Author; Second Author,,2019,,,,,", rows[2])
        assertEquals("Film,A Film,A Director,,2022-02-02,9,Loud,Cinema,,", rows[3])
        assertEquals("Series,A Series,A Creator,1,2023-03,9.25,A strong start,At home,,", rows[4])
        assertEquals("Game,A Game,A Developer,,2024-01-05,9.5,Again!,,Everything,1234", rows[5])
        assertEquals(listOf(""), rows.drop(6))
    }

    @Test
    fun itemFilesHaveARowForEachItem() {
        assertEquals(
            listOf(
                "\uFEFFTitle,Subtitle,Authors,Publisher,Published,ISBN-13,Pages,Language,Format,Times read,Last read,Where,Shelf,Status,Rating," +
                    "Not finished: rating,Not finished: review,Hidden from friends,Added,Private notes",
                "\"Typed, by hand\",A subtitle,First Author; Second Author,A Publisher,1999-12,9780140328721,321,fin,E-book,2,2021-03-04,Shelf,Novels," +
                    "Lent to a friend,8.25,,,Yes,2024-05-06T07:08:09Z,secret of the book",
                "From a source,,Third Author,,,9780261103573,,,,0,,Shelf,Novels,Dropped,2.25,2.25,Not for me,No,2024-05-06T07:08:09Z,",
                "'+Wanted,,,,,,,,,0,,Wishlist,,,,,,No,2024-05-06T07:08:09Z,",
                "From a source,,Third Author,,,9780261103573,,,,0,,Crate,,,,,,No,2024-05-06T07:08:09Z,secret in the crate",
                "'+Wanted,,,,,,,,,0,,Crate,,,,,,No,2024-05-06T07:08:09Z,",
                "",
            ),
            files.getValue("csv/books.csv").split("\r\n"),
        )
        assertEquals(
            listOf(
                "\uFEFFSeries,Season,Episodes seen,Not finished: rating,Not finished: review,Private notes",
                "A Series,1,8,3.25,Slow,secret of season 1", "A Series,2,0,,,secret of season 2", "",
            ),
            files.getValue("csv/seasons.csv").split("\r\n"),
        )
        assertTrue("Blu-ray; VHS" in files.getValue("csv/films.csv"))
        assertTrue("My machine,PC (Steam),4321" in files.getValue("csv/games.csv"), files["csv/games.csv"])
    }

    @Test
    fun spreadsheetRunsNoCell() {
        for (start in listOf("=", "+", "-", "@", "\t", "\r", "\n", "＝", "＋", "－", "＠")) {
            assertTrue(csvCell("${start}1+1").removePrefix("\"").startsWith("'"), start)
        }
        assertEquals("\"'=HYPERLINK(\"\"http://x\"\",\"\"y\"\")\"", csvCell("=HYPERLINK(\"http://x\",\"y\")"))
        assertEquals("a=b", csvCell("a=b"))
        assertEquals("", csvCell(""))
        assertEquals("\"a,b\"", csvCell("a,b"))
        assertEquals("\"two\nlines\"", csvCell("two\nlines"))
        assertEquals("\"two\rlines\"", csvCell("two\rlines"))
    }

    /** A name in a ZIP file can be `../..`, so no text of a user is a name. */
    @Test
    fun noTextOfTheUserIsAFileName() {
        val evil = "../../evil"
        val library = FullLibrary.books.copy(
            shelves = FullLibrary.books.shelves.map { it.copy(name = evil) },
            editions = FullLibrary.books.editions.map { it.copy(title = evil, authors = listOf(evil), sourceKey = evil) },
        )
        val names = FullLibrary.export(privateNotes = true, listOf(library)).keys
        assertTrue(names.all { Regex("[A-Za-z-]+(/[a-z]+)?\\.(json|csv|txt)").matches(it) }, "$names")
        assertEquals("art-library-2024-05-06.zip", archiveName(now))
    }

    @Test
    fun readmeNamesEachFile() {
        val readme = files.getValue("README.txt")
        for (name in files.keys - "README.txt" + "account.json" + "covers/") {
            assertTrue(name.substringBefore('/') in readme, name)
        }
        assertFalse(readme.any { it > '~' })
    }
}
