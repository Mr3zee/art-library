package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.GamePart
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The rules of films, series, and games by hand. All wings of the gateway are open, and no kind has a source. */
abstract class RecordsApiSuite : GatewaySuite() {
    /** An image that the gateway accepts. */
    protected abstract val png: ByteArray

    private val gateway by lazy { newGateway() }
    private val records get() = gateway.records
    private val film = RecordDetails.Film()

    private fun test(block: suspend () -> Unit) = run {
        gateway.auth.register(RegisterRequest("reader", "correct horse", "Reader"))
        block()
    }

    private fun other(name: String, code: String) =
        RecordDetails.Game(editions = listOf(GameEdition(GamePlatform.OTHER, GameCase.OTHER, OwnPlatform(name, code))))

    private suspend fun titles(query: String, kind: ItemKind = ItemKind.FILM, year: Int? = null) =
        records.search(kind, query, year).records.map { it.title }

    @Test
    fun createsFilm() = test {
        val cover = gateway.books.uploadCover(png, "image/png")
        val request = ManualRecordRequest(
            " Glass Harbor ", "Стеклянная гавань", "ru", 1987, cover.key, RecordDetails.Film(listOf(" Ira Vantongeren ", " "), 118),
        )
        val created = records.createManual(request)
        assertEquals("Glass Harbor", created.title)
        assertEquals("Стеклянная гавань" to "ru", created.originalTitle to created.originalLanguage)
        assertEquals(1987 to cover, created.year to created.cover)
        assertEquals(RecordDetails.Film(listOf("Ira Vantongeren"), 118), created.details)
        assertTrue(created.manual)
        assertEquals(created, records.get(created.id))
        assertNotEquals(created.id, records.createManual(request).id)

        val changed = records.updateManual(created.id, ManualRecordRequest("Harbor", " ", "", details = film))
        assertEquals(created.id to "Harbor", changed.id to changed.title)
        assertNull(changed.originalTitle ?: changed.originalLanguage ?: changed.year ?: changed.cover)
        assertEquals(changed, records.get(created.id))
    }

    @Test
    fun seriesGetsASeasonLater() = test {
        for (count in listOf(1, 20, 40)) {
            val seasons = (1..count).map { Season(it, episodes = it, year = 1950 + it) }
            val details = RecordDetails.Series(listOf("Mo"), seasons)
            val created = records.createManual(ManualRecordRequest("Tide $count", details = details))
            assertEquals(details, created.details)
            val more = details.copy(seasons = listOf(Season(count + 1), Season(0, "Specials", 0)) + seasons)
            val changed = records.updateManual(created.id, ManualRecordRequest("Tide $count", details = more))
            assertEquals((0..count + 1).toList(), (changed.details as RecordDetails.Series).seasons.map { it.number })
            assertEquals(changed, records.get(created.id))
        }
        val twice = RecordDetails.Series(seasons = listOf(Season(1), Season(1)))
        assertError(400, ApiErrorCode.BAD_REQUEST) { records.createManual(ManualRecordRequest("Tide", details = twice)) }
    }

    @Test
    fun gameHasEditionsAndParts() = test {
        val game = RecordDetails.Game(
            developers = listOf("Dev"),
            publishers = listOf("Pub"),
            editions = listOf(
                GameEdition(GamePlatform.PLAYSTATION_5, GameCase.BLU_RAY_CASE),
                GameEdition(GamePlatform.PLAYSTATION_5, GameCase.DIGITAL),
                GameEdition(GamePlatform.OTHER, GameCase.BIG_BOX, OwnPlatform("Amiga", "AMI")),
                GameEdition(GamePlatform.OTHER, GameCase.OTHER),
            ),
            parts = listOf(GamePart("More", GamePartKind.DLC), GamePart("Much more", GamePartKind.EXPANSION)),
        )
        assertEquals(game, records.createManual(ManualRecordRequest("Lantern", details = game)).details)
    }

    @Test
    fun ownPlatformHasOneCode() = test {
        records.createManual(ManualRecordRequest("One", details = other("Amiga", "ami")))
        records.createManual(ManualRecordRequest("Two", details = other("AMIGA", "AMI")))
        val third = records.createManual(ManualRecordRequest("Three", details = other("Amstrad", "AMS")))
        assertEquals(listOf(OwnPlatform("Amiga", "AMI"), OwnPlatform("Amstrad", "AMS")), records.ownPlatforms())
        val taken = ManualRecordRequest("Three", details = other("Amstrad", "AMI"))
        assertError(409, ApiErrorCode.PLATFORM_CODE_USED) { records.createManual(taken) }
        assertError(409, ApiErrorCode.PLATFORM_CODE_USED) { records.updateManual(third.id, taken) }
        // The code of a built-in platform.
        assertError(400, ApiErrorCode.BAD_REQUEST) { records.createManual(ManualRecordRequest("Clone", details = other("Clone", "GB"))) }

        gateway.auth.register(RegisterRequest("ann", "correct horse", "Ann"))
        assertEquals(emptyList(), records.ownPlatforms())
        records.createManual(taken)
    }

    @Test
    fun searchesOwnRecords() = test {
        for ((title, year) in listOf("Night Amélie" to 1990, "The Amelie" to 1991, "Amélie Returns" to 1991)) {
            records.createManual(ManualRecordRequest(title, "Ёлка", year = year, details = film))
        }
        records.createManual(ManualRecordRequest("Amelie", details = other("Amiga", "AMI")))
        assertEquals(listOf("The Amelie", "Amélie Returns", "Night Amélie"), titles("AMELIE"))
        assertEquals(listOf("The Amelie", "Amélie Returns"), titles("amélie!", year = 1991))
        assertEquals(listOf("Night Amélie"), titles("ame nig"))
        assertEquals(3, titles("елка").size)
        assertEquals(listOf("Amelie"), titles("amelie", ItemKind.GAME))
        assertEquals(emptyList(), titles("amelie", ItemKind.SERIES))
        assertEquals(emptyList(), titles("am%lie"))
        val one = records.search(ItemKind.FILM, "amelie", limit = 1)
        assertEquals(1 to false, one.records.size to one.hasSource)
    }

    /** Another user learns nothing about who has what. */
    @Test
    fun recordByHandBelongsToItsCreator() = test {
        val created = records.createManual(ManualRecordRequest("Harbor", details = film))
        gateway.auth.register(RegisterRequest("ann", "correct horse", "Ann"))
        assertEquals(emptyList(), titles("harbor"))
        assertError(403, ApiErrorCode.FORBIDDEN) { records.updateManual(created.id, ManualRecordRequest("Mine", details = film)) }
        val second = records.createManual(ManualRecordRequest("Harbor", details = film))
        assertNotEquals(created.id, second.id)
        assertEquals(listOf("Harbor"), titles("harbor"))
        gateway.auth.login(LoginRequest("reader", "correct horse"))
        assertEquals(created, records.search(ItemKind.FILM, "harbor").records.single())
    }

    @Test
    fun rejectsWrongValues() = test {
        val created = records.createManual(ManualRecordRequest("Harbor", details = film))
        assertError(400, ApiErrorCode.BAD_REQUEST) { records.createManual(ManualRecordRequest(" ", details = film)) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { records.createManual(ManualRecordRequest("A", year = 1, details = film)) }
        assertError(409, ApiErrorCode.COVER_NOT_FOUND) { records.createManual(ManualRecordRequest("A", coverKey = "x", details = film)) }
        // The kind of a record can't change.
        assertError(400, ApiErrorCode.BAD_REQUEST) { records.updateManual(created.id, ManualRecordRequest("A", details = RecordDetails.Series())) }
        assertError(404, ApiErrorCode.NOT_FOUND) { records.updateManual("x", ManualRecordRequest("A", details = film)) }
        assertError(404, ApiErrorCode.NOT_FOUND) { records.get("x") }
        assertError(400, ApiErrorCode.BAD_REQUEST) { records.search(ItemKind.FILM, " ") }
        assertError(400, ApiErrorCode.BAD_REQUEST) { records.search(ItemKind.BOOK, "a") }
        assertError(400, ApiErrorCode.BAD_REQUEST) { records.search(ItemKind.FILM, "a", year = 1) }
        for (limit in listOf(0, 51)) assertError(400, ApiErrorCode.BAD_REQUEST) { records.search(ItemKind.FILM, "a", limit = limit) }
    }
}
