package io.github.mr3zee.artlibrary.client.records

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.coversOfTheDay
import io.github.mr3zee.artlibrary.client.deleteItem
import io.github.mr3zee.artlibrary.client.items.FilmFace
import io.github.mr3zee.artlibrary.client.items.GameFace
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.RecordLimits
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.sortTitle
import io.github.mr3zee.artlibrary.domain.wingOf
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class RecordCatalogViewModelTest {
    private val server = InMemoryGateway(openWings = Wing.entries.toSet())
    private val png = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)

    private inner class Room(scope: TestScope, val kind: ItemKind) {
        val dispatcher = UnconfinedTestDispatcher(scope.testScheduler)
        val api = FaultyGateway(server)
        val store = LibraryStore(api.library(wingOf(kind)))
        val drafts = Drafts(dispatcher)
        var model = newModel()
        val state get() = model.state.value
        val card get() = checkNotNull(state.manual)

        fun newModel() = RecordCatalogViewModel(api.records, api.books, store, drafts, wingOf(kind), dispatcher, pause = 300.milliseconds)

        suspend fun library() = server.library(wingOf(kind)).getLibrary()
        suspend fun itemOf(recordId: String) = library().items.single { it.recordId == recordId }.id
        fun search(text: String) {
            model.type(text)
            model.submit()
        }

        fun write(title: String) {
            model.writeByHand()
            model.typeField(RecordField.TITLE, title)
        }

        fun problemAt(field: RecordField) = card.fields.getValue(field).problem?.id
    }

    private suspend fun TestScope.room(kind: ItemKind) = Room(this, kind).apply {
        model.subscribe {}
        store.load()
        model.chooseKind(kind)
    }

    private val kinds = ItemKind.entries - ItemKind.BOOK

    @Test
    fun searchesAfterAPauseAndSaysThatItKnowsOnlyTheOwnRecords() = runTest {
        for ((kind, text) in mapOf(ItemKind.FILM to "tram named", ItemKind.SERIES to "brass weather", ItemKind.GAME to "owl dentist")) {
            val room = room(kind)
            assertNull(room.state.sourceNote)
            room.model.type(text.take(2))
            advanceTimeBy(1_000)
            assertEquals(0, room.api.count("searchRecords"))
            room.model.type(text)
            advanceTimeBy(200)
            assertEquals(0, room.api.count("searchRecords"))
            advanceTimeBy(200)
            runCurrent()
            assertEquals(1, room.state.cards.size)
            assertEquals("client.catalog.by-hand-only.${kind.name.lowercase()}", room.state.sourceNote?.id)
            assertFalse(room.state.isBusy)

            room.search("no such title")
            assertEquals("client.catalog.nothing-found.${kind.name.lowercase()}", room.state.problem?.message?.id)
            assertTrue(room.state.offersManual)
            room.search("a".repeat(BookLimits.SEARCH_QUERY_MAX_LENGTH + 1))
            assertEquals("client.item.text-too-long", room.state.textProblem?.id)
            // The limit of new cards has other words.
            room.api.reject("searchRecords", apiError(429, ApiErrorCode.TOO_MANY_REQUESTS))
            room.search(text)
            assertEquals("client.problem.pause", room.state.problem?.message?.id)
            room.api.reject("searchRecords", noConnection)
            room.search(text)
            assertEquals(ProblemKind.NO_CONNECTION, room.state.problem?.kind)
            room.model.submit()
            assertNull(room.state.problem)
        }
    }

    @Test
    fun aResultSaysWhereTheItemIs() = runTest {
        val room = room(ItemKind.FILM)
        room.search("lamplighter")
        val owned = checkNotNull(room.state.cards.single().owned)
        assertEquals("client.catalog.on-shelf.film" to mapOf<String, Any>("name" to "Late shows"), owned.text.id to owned.text.args)
        room.model.choose(0)
        room.model.placeOnCart()
        assertEquals(0, room.api.count("addItem"))
        assertNotNull(room.state.inHand?.owned)
        room.model.putAway()
        assertNull(room.state.inHand)
        val onCart = room.library().cart.first()
        val title = room.library().run { records.single { it.id == items.single { item -> item.id == onCart }.recordId }.title }
        room.search(title)
        assertEquals("client.catalog.on-cart.film", room.state.cards.single().owned?.text?.id)
        server.library(Wing.VIDEO).putInCrate(onCart, emptyList())
        room.store.refresh()
        assertEquals("client.catalog.in-crate.film", room.state.cards.single().owned?.text?.id)
        room.model.choose(7)
        assertEquals("client.catalog.no-card", room.state.problem?.message?.id)
    }

    @Test
    fun aFoundRecordGoesOnAShelf() = runTest {
        val room = room(ItemKind.FILM)
        val shelf = room.library().shelves.first().id
        room.search("orchard that owed")
        val taken = room.state.cards.single().owned
        if (taken != null) server.library(Wing.VIDEO).deleteItem(taken.itemId)
        room.store.refresh()
        room.model.choose(0)
        assertEquals(emptyList(), room.state.cards)
        assertIs<FilmFace>(room.state.inHand?.face)
        val gate = room.api.stop("addItem")
        room.model.placeOnShelf(shelf, index = 1)
        assertEquals(true, room.state.inHand?.isPlacing)
        room.model.type("x")
        room.model.putAway()
        assertEquals(true, room.state.inHand?.isPlacing)
        gate.complete(Unit)
        assertNull(room.state.inHand)
        assertEquals("", room.state.text)
        val placed = checkNotNull(room.state.lastPlaced)
        assertEquals(placed.itemId, room.library().shelves.first().itemIds[1])
        assertEquals(1, placed.index)
        room.model.placeOnCart()
        assertEquals("client.catalog.nothing-in-hand", room.state.problem?.message?.id)
    }

    @Test
    fun aFailedPlaceKeepsTheHand() = runTest {
        val room = room(ItemKind.FILM)
        room.write("New film")
        room.model.saveManual()
        room.api.reject("addItem", apiError(404, ApiErrorCode.NOT_FOUND))
        room.model.placeOnShelf("gone")
        assertEquals("client.catalog.shelf-is-gone", room.state.inHand?.problem?.message?.id)
        // The server has the item, but its answer is lost.
        room.api.lose("addItem", noConnection)
        room.model.placeOnCart()
        assertNull(room.state.inHand)
        assertEquals(1, room.library().run { items.count { item -> records.any { it.id == item.recordId && it.title == "New film" } } })
    }

    @Test
    fun aFilmByHandHasItsFields() = runTest {
        val room = room(ItemKind.FILM)
        room.model.type("Snow at the Depot")
        room.model.writeByHand()
        assertEquals("Snow at the Depot", room.card.fields.getValue(RecordField.TITLE).text)
        assertEquals(recordFieldsOf(ItemKind.FILM), room.card.fields.keys.toList())
        room.model.typeField(RecordField.PEOPLE, "Ann Lee, Bo Berg")
        room.model.typeField(RecordField.YEAR, "1961")
        room.model.typeField(RecordField.RUNTIME, "97")
        room.model.typeField(RecordField.ORIGINAL_TITLE, "Sníh v depu")
        room.model.typeField(RecordField.LANGUAGE, "CS")
        assertEquals(listOf("Ann Lee", "Bo Berg"), room.card.people)
        room.model.saveManual()
        assertNull(room.state.manual)
        val record = checkNotNull(room.state.inHand).record
        assertEquals(RecordDetails.Film(listOf("Ann Lee", "Bo Berg"), 97), record.details)
        assertEquals(listOf<Any?>("Snow at the Depot", "Sníh v depu", "cs", 1961, true), record.run { listOf(title, originalTitle, originalLanguage, year, manual) })
        room.model.placeOnCart()
        assertTrue(room.library().items.any { it.recordId == record.id && it.place == ItemPlace.Cart })
    }

    @Test
    fun wrongFieldsHaveReadableProblems() = runTest {
        val room = room(ItemKind.FILM)
        room.model.writeByHand()
        room.model.finishField(RecordField.TITLE)
        // An empty field shows nothing until the user tries to save.
        assertNull(room.problemAt(RecordField.TITLE))
        room.model.saveManual()
        assertEquals("client.catalog.title-empty", room.problemAt(RecordField.TITLE))
        val wrong = listOf(
            Triple(RecordField.TITLE, "a".repeat(RecordLimits.TITLE_MAX_LENGTH + 1), "client.item.text-too-long"),
            Triple(RecordField.TITLE, "a\u0007b", "client.item.text-wrong-character"),
            Triple(RecordField.LANGUAGE, "Czech", "client.catalog.language"),
            Triple(RecordField.YEAR, "last year", "client.catalog.not-a-number"),
            Triple(RecordField.YEAR, "12", "client.catalog.year-range"),
            Triple(RecordField.RUNTIME, "0", "client.catalog.runtime-range"),
            Triple(RecordField.PEOPLE, List(RecordLimits.MAX_NAMES + 1) { "Name $it" }.joinToString(";"), "client.catalog.too-many-names"),
            Triple(RecordField.PEOPLE, "a".repeat(RecordLimits.NAME_MAX_LENGTH + 1), "client.item.text-too-long"),
        )
        for ((field, text, problem) in wrong) {
            val old = room.card.fields.getValue(field).text
            room.model.typeField(field, text)
            assertEquals(problem, room.problemAt(field), text.take(20))
            room.model.saveManual()
            room.model.typeField(field, old)
        }
        assertEquals(0, room.api.count("createRecord"))
        room.model.cancelManual()
        assertNull(room.state.manual)
        room.model.cancelManual()
        assertEquals("client.catalog.no-manual", room.state.problem?.message?.id)
    }

    @Test
    fun aSeriesHasARowForEachSeason() = runTest {
        val room = room(ItemKind.SERIES)
        room.write("Night Ferry")
        room.model.fillSeasons(count = 3, episodes = 22)
        room.model.addSeason()
        room.model.addSpecials()
        room.model.addSpecials()
        fun numbers() = room.card.seasons.map { it.fields.getValue(SeasonField.NUMBER).text }
        assertEquals(listOf("1", "2", "3", "4", "0"), numbers())
        val fourth = room.card.seasons[3].id
        room.model.typeSeason(fourth, SeasonField.NUMBER, "3")
        room.model.finishRow(fourth)
        assertEquals("client.catalog.season-twice", room.card.seasons[3].fields.getValue(SeasonField.NUMBER).problem?.id)
        room.model.typeSeason(fourth, SeasonField.NUMBER, "")
        assertEquals("client.catalog.not-a-number", room.card.seasons[3].fields.getValue(SeasonField.NUMBER).problem?.id)
        room.model.typeSeason(fourth, SeasonField.NUMBER, "1999")
        room.model.typeSeason(fourth, SeasonField.EPISODES, "100000")
        assertEquals("client.catalog.episodes-range", room.card.seasons[3].fields.getValue(SeasonField.EPISODES).problem?.id)
        room.model.saveManual()
        assertEquals(0, room.api.count("createRecord"))
        room.model.typeSeason(fourth, SeasonField.EPISODES, "")
        room.model.typeSeason(fourth, SeasonField.NAME, "The long year")
        room.model.removeSeason(room.card.seasons.last().id)
        // The rows that exist keep their episodes.
        room.model.fillSeasons(count = 4, episodes = 10)
        room.model.saveManual()
        val seasons = assertIs<RecordDetails.Series>(room.state.inHand?.record?.details).seasons.associate { it.number to it.episodes }
        assertEquals(mapOf(1 to 22, 2 to 22, 3 to 22, 4 to 10, 1999 to null), seasons)
    }

    @Test
    fun aSeriesHasALimitOfSeasons() = runTest {
        val room = room(ItemKind.SERIES)
        room.write("Night Ferry")
        room.model.fillSeasons(RecordLimits.MAX_SEASONS + 1, null)
        assertEquals("client.catalog.season-limit" to 0, room.card.problem?.message?.id to room.card.seasons.size)
        room.model.fillSeasons(RecordLimits.MAX_SEASONS, null)
        assertNull(room.card.problem)
        room.model.addSpecials()
        assertEquals("client.catalog.season-limit", room.card.problem?.message?.id)
    }

    @Test
    fun aGameHasPlatformsAndAdditionsAndItsCopyIsTheLastStep() = runTest {
        val room = room(ItemKind.GAME)
        room.write("Tin Garden")
        room.model.typeField(RecordField.PUBLISHERS, "Smith, Jones and Co;")
        room.model.addEdition(GamePlatform.SUPER_NES)
        room.model.addEdition(GamePlatform.PC)
        assertEquals(listOf(GamePlatform.SUPER_NES.usualCase, GamePlatform.PC.usualCase), room.card.editions.map { it.case })
        assertTrue(room.card.editions.all { it.fields.isEmpty() })
        room.model.chooseCase(room.card.editions.last().id, GameCase.BIG_BOX)
        room.model.addAddition(GamePartKind.DLC)
        room.model.saveManual()
        assertEquals("client.catalog.addition-name", room.card.additions.single().name.problem?.id)
        room.model.typeAddition(room.card.additions.single().id, "Hat Pack")
        room.model.addEdition(GamePlatform.PC)
        room.model.chooseCase(room.card.editions.last().id, GameCase.BIG_BOX)
        room.model.saveManual()
        assertEquals("client.catalog.edition-twice", room.card.editions.last().fields.getValue(EditionField.NAME).problem?.id)
        room.model.removeEdition(room.card.editions.last().id)
        room.model.saveManual()

        val hand = checkNotNull(room.state.inHand)
        assertEquals(listOf("Smith, Jones and Co"), assertIs<RecordDetails.Game>(hand.record.details).publishers)
        assertEquals(2 to null, hand.editions.size to hand.copy)
        assertNull(assertIs<GameFace>(hand.face).code)
        val copy = GameCopy(GameEdition(GamePlatform.PC, GameCase.BIG_BOX), GameStore.GOG)
        room.model.chooseCopy(GameCopy(GameEdition(GamePlatform.SUPER_NES, GameCase.CARTRIDGE_BOX), GameStore.GOG))
        assertEquals("client.game.copy-wrong", room.state.inHand?.problem?.message?.id)
        room.model.chooseCopy(copy)
        assertEquals("GOG", assertIs<GameFace>(room.state.inHand?.face).code)
        room.model.placeOnShelf(room.library().shelves.first().id)
        assertEquals(copy, room.library().items.single { it.recordId == hand.record.id }.edition)

        // With one platform, there is nothing to choose.
        room.write("Tin Garden 2")
        room.model.addEdition(GamePlatform.GAME_BOY)
        room.model.saveManual()
        assertEquals(GamePlatform.GAME_BOY, room.state.inHand?.copy?.edition?.platform)
    }

    @Test
    fun anUnknownPlatformGetsAProposedCode() = runTest {
        val room = room(ItemKind.GAME)
        room.write("Tin Garden")
        room.model.addEdition(GamePlatform.OTHER)
        val id = room.card.editions.single().id
        fun field(field: EditionField) = room.card.editions.single { it.id == id }.fields.getValue(field)
        room.model.saveManual()
        assertEquals("client.catalog.platform-name" to "client.catalog.platform-code", field(EditionField.NAME).problem?.id to field(EditionField.CODE).problem?.id)
        room.model.typePlatformName(id, "Amiga")
        assertEquals("AMI", field(EditionField.CODE).text)
        // The user has this platform in another game, so its code is known.
        room.model.typePlatformName(id, "dozen box")
        assertEquals("DZB", field(EditionField.CODE).text)
        room.model.typePlatformName(id, "Dozen Bricks")
        assertFalse(field(EditionField.CODE).text == "DZB")
        room.model.typePlatformCode(id, "ps2")
        assertEquals("client.catalog.platform-code-used", field(EditionField.CODE).problem?.id)
        room.model.typePlatformCode(id, "dzb")
        // The code is written, so the name doesn't change it any more.
        room.model.typePlatformName(id, "Dozen Bricks 2")
        assertEquals("dzb", field(EditionField.CODE).text)
        room.model.saveManual()
        assertEquals("client.catalog.platform-code-used", room.card.problem?.message?.id)
        room.model.typePlatformCode(id, "")
        assertTrue(field(EditionField.CODE).text.isNotEmpty())
        room.model.saveManual()
        assertEquals("Dozen Bricks 2", room.state.inHand?.copy?.edition?.ownPlatform?.name)
        assertTrue(server.records.ownPlatforms().any { it == OwnPlatform("Dozen Bricks 2", it.code) })
    }

    @Test
    fun theLimitsOfAGameHaveReasons() = runTest {
        val room = room(ItemKind.GAME)
        room.write("Tin Garden")
        repeat(RecordLimits.MAX_GAME_EDITIONS + 1) { room.model.addEdition(GamePlatform.PC) }
        assertEquals("client.catalog.edition-limit" to RecordLimits.MAX_GAME_EDITIONS, room.card.problem?.message?.id to room.card.editions.size)
        repeat(RecordLimits.MAX_GAME_PARTS + 1) { room.model.addAddition(GamePartKind.EXPANSION) }
        assertEquals("client.catalog.addition-limit" to RecordLimits.MAX_GAME_PARTS, room.card.problem?.message?.id to room.card.additions.size)
        room.model.removeAddition(room.card.additions.first().id)
        assertNull(room.card.problem)
        // The seasons belong to a series.
        room.model.addSeason()
        assertEquals(emptyList(), room.card.seasons)
    }

    @Test
    fun aRefusedCardKeepsItsWordsAndSaysWhy() = runTest {
        for (kind in kinds) {
            val room = room(kind)
            room.write("One more")
            for ((error, expected) in listOf(
                apiError(429, ApiErrorCode.TOO_MANY_REQUESTS) to "client.problem.pause",
                apiError(400, ApiErrorCode.BAD_REQUEST) to "client.catalog.refused",
                apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE) to "client.problem.unavailable",
            )) {
                room.api.reject("createRecord", error)
                room.model.saveManual()
                assertEquals(expected, room.card.problem?.message?.id)
                assertFalse(room.card.isSaving)
            }
            assertEquals("One more", room.card.fields.getValue(RecordField.TITLE).text)
        }
    }

    @Test
    fun theLimitOfTheDayHasItsOwnSentence() = runTest {
        val request = ManualRecordRequest("Many", details = RecordDetails.Film())
        repeat(RecordLimits.MAX_NEW_RECORDS_PER_DAY) { server.records.createManual(request) }
        for (kind in kinds) {
            val room = room(kind)
            room.write("One more")
            room.model.saveManual()
            assertEquals(ClientMessages.catalogTooManyCards(RecordLimits.MAX_NEW_RECORDS_PER_DAY), room.card.problem?.message)
        }
    }

    @Test
    fun aLostAnswerMakesNoSecondCard() = runTest {
        for (kind in kinds) {
            val room = room(kind)
            room.write("Only once $kind")
            room.api.lose("createRecord", noConnection)
            room.model.saveManual()
            assertNotNull(room.card.problem)
            room.model.saveManual()
            assertNotNull(room.state.inHand)
            assertEquals(1, server.records.search(kind, "Only once $kind").records.size)
        }
    }

    @Test
    fun theCardWaitsForItsPicture() = runTest {
        val room = room(ItemKind.FILM)
        room.write("With a poster")
        val refused = listOf(
            (ByteArray(0) to "image/png") to "client.catalog.cover-empty",
            (png to "image/gif") to "client.catalog.cover-not-an-image",
            (ByteArray(BookLimits.COVER_MAX_BYTES + 1) to "image/png") to "client.catalog.cover-too-large",
        )
        for ((picture, expected) in refused) {
            room.model.addCover(picture.first, picture.second)
            assertEquals(expected, assertIs<PosterState.Failed>(room.card.cover).problem.id)
            room.model.retryCover()
        }
        assertEquals(0, room.api.count("uploadCover"))
        for ((error, expected) in listOf(
            apiError(413, ApiErrorCode.PAYLOAD_TOO_LARGE) to ("client.catalog.cover-too-large" to false),
            apiError(415, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE) to ("client.catalog.cover-not-an-image" to false),
            apiError(429, ApiErrorCode.TOO_MANY_REQUESTS) to ("client.catalog.cover-busy" to true),
            noConnection to ("client.catalog.cover-failed" to true),
            coversOfTheDay to ("client.catalog.too-many-covers" to true),
        )) {
            room.api.reject("uploadCover", error)
            room.model.addCover(png, "image/png")
            assertEquals(expected, assertIs<PosterState.Failed>(room.card.cover).run { problem.id to canRetry })
        }
        // The user decides about a failed picture.
        room.model.saveManual()
        assertEquals(0, room.api.count("createRecord"))
        val gate = room.api.stop("uploadCover")
        room.model.retryCover()
        room.model.saveManual()
        assertTrue(room.card.isSaving)
        room.model.typeField(RecordField.TITLE, "Other")
        room.model.cancelManual()
        gate.complete(Unit)
        assertNotNull(room.state.inHand?.record?.cover)
        assertEquals("With a poster", room.state.inHand?.record?.title)

        room.write("Second")
        room.model.addCover(png, "image/png")
        room.api.reject("createRecord", apiError(409, ApiErrorCode.COVER_NOT_FOUND))
        room.model.saveManual()
        assertEquals("client.catalog.cover-lost", assertIs<PosterState.Failed>(room.card.cover).problem.id)
        room.model.removeCover()
        assertEquals(PosterState.None, room.card.cover)
    }

    @Test
    fun theUserCorrectsARecordByHand() = runTest {
        for ((kind, recordId) in mapOf(ItemKind.FILM to "film-by-hand", ItemKind.SERIES to "series-by-hand", ItemKind.GAME to "game-by-hand")) {
            val room = room(kind)
            val before = room.library().records.single { it.id == recordId }
            room.model.openCard(room.itemOf(recordId))
            assertEquals(recordId to false, room.card.recordId to room.card.isReadOnly)
            assertIs<PosterState.Ready>(room.card.cover)
            // Without a change, the record stays as it is.
            room.model.saveManual()
            assertNull(room.state.manual)
            assertEquals(before, room.library().records.single { it.id == recordId })

            room.model.openCard(room.itemOf(recordId))
            room.model.typeField(RecordField.TITLE, "A better title")
            room.model.typeField(RecordField.PEOPLE, "Lee, Ann")
            room.model.saveManual()
            assertNull(room.state.inHand)
            val after = room.library().records.single { it.id == recordId }
            assertEquals("A better title" to before.cover, after.title to after.cover)
            assertEquals(listOf("Lee, Ann"), after.people)
            assertEquals(after, room.store.state.value.library?.records?.single { it.id == recordId })
            room.model.openCard(room.itemOf(recordId))
            assertEquals(listOf("Lee, Ann"), room.card.people)
        }
    }

    @Test
    fun aRecordFromASourceIsReadOnly() = runTest {
        val room = room(ItemKind.SERIES)
        room.model.openCard(room.itemOf("series-3"))
        assertTrue(room.card.isReadOnly)
        assertEquals(4, room.card.seasons.size)
        room.model.typeField(RecordField.TITLE, "Mine")
        assertEquals("client.catalog.read-only", room.card.problem?.message?.id)
        room.model.addSeason()
        room.model.removeCover()
        room.model.saveManual()
        assertEquals(4 to "Copper Hollow Night Shift", room.card.seasons.size to room.card.fields.getValue(RecordField.TITLE).text)
        assertEquals(0, room.api.count("updateRecord"))
        // A card that the user only reads makes place for another one.
        room.model.openCard(room.itemOf("series-1"))
        assertEquals("series-1", room.card.recordId)
        room.model.writeByHand()
        assertNull(room.card.recordId)
        room.model.openCard("nothing")
        assertEquals("client.item.changed", room.state.problem?.message?.id)
    }

    @Test
    fun anUnfinishedCardStays() = runTest {
        val room = room(ItemKind.FILM)
        room.write("Half a card")
        room.model.openCard(room.itemOf("film-by-hand"))
        assertEquals("client.catalog.finish-card-first" to "Half a card", room.card.problem?.message?.id to room.card.fields.getValue(RecordField.TITLE).text)
        // The drawer closes and opens again.
        room.model.close()
        room.model = room.newModel().apply { subscribe {} }
        assertEquals("Half a card", room.card.fields.getValue(RecordField.TITLE).text)
        room.model.chooseKind(ItemKind.SERIES)
        assertEquals(ItemKind.FILM to ItemKind.SERIES, room.card.kind to room.state.kind)
        // Another reader signs in.
        room.drafts.clear()
        assertNull(room.state.manual)
        assertEquals(ItemKind.FILM, room.state.kind)
        // A card without a change isn't in the way.
        room.model.openCard(room.itemOf("film-by-hand"))
        room.model.openCard(room.itemOf("film-1"))
        assertEquals("film-1", room.card.recordId)
    }

    @Test
    fun eachRoomHasItsKinds() = runTest {
        assertEquals(listOf(ItemKind.FILM, ItemKind.SERIES), room(ItemKind.SERIES).state.kinds)
        assertEquals(listOf(ItemKind.GAME), room(ItemKind.GAME).state.kinds)
        val room = room(ItemKind.FILM)
        room.search("the")
        val films = room.state.cards.map { it.record.id }
        room.model.chooseKind(ItemKind.SERIES)
        runCurrent()
        assertTrue(room.state.cards.isNotEmpty() && room.state.cards.none { it.record.id in films })
    }

    @Test
    fun aDrawerHasTheOwnRecordsWithItsLetters() = runTest {
        val room = room(ItemKind.FILM)
        assertEquals(emptyList(), room.state.cards)
        val drawers = listOf(Letters('A', 'D'), Letters('E', 'H'), Letters('I', 'Z'))
        val found = drawers.flatMap { drawer ->
            room.model.chooseLetters(drawer)
            assertEquals(drawer, room.state.letters)
            val titles = room.state.cards.map { sortTitle(it.record.title) }
            assertTrue(titles.all(drawer::hasTitle))
            assertEquals(titles.sorted(), titles)
            room.state.cards.map { it.record.id }
        }
        // Each film of the room, also of the cart and of the crate, is in exactly one drawer.
        val library = room.library()
        assertEquals((library.items + library.crate.map { it.item }).filter { it.kind == ItemKind.FILM }.map { it.recordId }.sorted(), found.sorted())
        assertTrue(room.state.cards.all { it.owned != null })
        assertEquals(0, room.api.count("searchRecords"))

        // A search is about all drawers, and an empty text shows the drawer again.
        val inDrawer = room.state.cards
        room.search("lamplighter")
        assertEquals(1, room.state.cards.size)
        room.model.type("")
        assertEquals(inDrawer, room.state.cards)
        room.model.choose(0)
        assertEquals(inDrawer.first().owned, room.state.inHand?.owned)
        room.model.putAway()
        room.model.chooseKind(ItemKind.SERIES)
        assertTrue(room.state.cards.isNotEmpty() && room.state.cards.all { it.record.details is RecordDetails.Series })
        room.model.chooseLetters(null)
        assertEquals(emptyList(), room.state.cards)
    }

    @Test
    fun theFirstAndTheLastDrawerHaveTheOtherTitles() {
        val (first, last) = Letters('A', 'D') to Letters('W', 'Z')
        for (title in listOf("12 Angry Clocks", "The 39 Trams", "Ábel", "?!", "")) assertEquals(true to false, first.hasTitle(sortTitle(title)) to last.hasTitle(sortTitle(title)), title)
        for (title in listOf("Ёлка", "雪国", "Zoo")) assertEquals(false to true, first.hasTitle(sortTitle(title)) to last.hasTitle(sortTitle(title)), title)
    }

    @Test
    fun aFailedSaveCanBeTriedAgain() = runTest {
        for (kind in kinds) {
            val room = room(kind)
            fun saved() = room.state.inHand?.record
            room.model.tryAgain()
            room.write("Saved once $kind")
            assertFalse(room.state.canTryAgain)
            room.api.reject("createRecord", noConnection)
            room.model.saveManual()
            assertEquals(ProblemKind.NO_CONNECTION to true, room.card.problem?.kind to room.state.canTryAgain)
            // Another view model of the same reader has the same slip.
            assertTrue(room.newModel().state.value.canTryAgain)
            // The server has the card, but its answer is lost.
            room.api.lose("createRecord")
            room.model.tryAgain()
            assertTrue(room.state.canTryAgain)
            room.model.tryAgain()
            assertFalse(room.state.canTryAgain)
            assertEquals("Saved once $kind", saved()?.title)
            assertEquals(2, room.api.count("createRecord"))

            // The same for the way into the room.
            val shelf = room.library().shelves.first().id
            room.api.reject("addItem", noConnection)
            room.model.placeOnShelf(shelf, index = 1)
            assertTrue(room.state.inHand?.problem != null && room.state.canTryAgain)
            room.model.tryAgain()
            assertEquals(null to false, room.state.inHand to room.state.canTryAgain)
            assertEquals(room.state.lastPlaced?.itemId, room.library().shelves.first().itemIds[1])
        }
    }

    @Test
    fun aProblemThatStaysHasNoSecondTry() = runTest {
        val room = room(ItemKind.FILM)
        room.write("Refused")
        room.api.reject("createRecord", apiError(400, ApiErrorCode.BAD_REQUEST))
        room.model.saveManual()
        assertEquals("client.catalog.refused" to false, room.card.problem?.message?.id to room.state.canTryAgain)
        val calls = room.api.count("createRecord")
        room.model.tryAgain()
        assertEquals(calls, room.api.count("createRecord"))
        room.model.dismissProblem()
        assertEquals(null to "Refused", room.card.problem to room.card.fields.getValue(RecordField.TITLE).text)
        room.api.reject("createRecord", noConnection)
        room.model.saveManual()
        // A change of the card is an answer to the problem too.
        room.model.typeField(RecordField.TITLE, "Refused no more")
        assertFalse(room.state.canTryAgain)
        room.model.saveManual()
        room.api.reject("addItem", noConnection)
        room.model.placeOnCart()
        room.model.dismissProblem()
        assertEquals(null to false, room.state.inHand?.problem to room.state.canTryAgain)
        assertNotNull(room.state.inHand)
    }

    @Test
    fun aFailedCorrectionCanBeTriedAgain() = runTest {
        val room = room(ItemKind.FILM)
        room.model.openCard(room.itemOf("film-by-hand"))
        assertEquals(room.itemOf("film-by-hand"), room.card.itemId)
        room.model.typeField(RecordField.TITLE, "Our Winter at Pebble Quay")
        room.api.reject("updateRecord", noConnection)
        room.model.saveManual()
        assertTrue(room.state.canTryAgain)
        room.model.tryAgain()
        assertEquals(null to false, room.state.manual to room.state.canTryAgain)
        assertEquals("Our Winter at Pebble Quay", room.library().records.single { it.id == "film-by-hand" }.title)
    }

    @Test
    fun aNewCardCanChangeItsKind() = runTest {
        val room = room(ItemKind.SERIES)
        room.write("Night Ferry")
        room.model.typeField(RecordField.PEOPLE, "Ann Lee")
        room.model.fillSeasons(count = 2, episodes = null)
        room.model.typeSeason(room.card.seasons.first().id, SeasonField.NUMBER, "wrong")
        room.model.chooseCardKind(ItemKind.FILM)
        assertEquals(ItemKind.FILM to ItemKind.FILM, room.card.kind to room.state.kind)
        assertEquals(listOf("Night Ferry", "Ann Lee"), listOf(RecordField.TITLE, RecordField.PEOPLE).map { room.card.fields.getValue(it).text })
        assertEquals(emptyList(), room.card.seasons)
        room.model.chooseCardKind(ItemKind.SERIES)
        assertEquals(2, room.card.seasons.size)
        room.model.chooseCardKind(ItemKind.FILM)
        room.model.saveManual()
        assertEquals(RecordDetails.Film(listOf("Ann Lee")), room.state.inHand?.record?.details)
        assertEquals(listOf("Night Ferry", ItemKind.FILM), room.state.inHand?.bookFace?.run { listOf(title, kind) })
        // A saved record keeps its kind.
        room.model.openCard(room.itemOf("film-by-hand"))
        room.model.chooseCardKind(ItemKind.SERIES)
        assertEquals(ItemKind.FILM, room.card.kind)
    }
}
