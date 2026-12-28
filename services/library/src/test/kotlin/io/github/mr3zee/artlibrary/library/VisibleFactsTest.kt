package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.domain.Wing as Wings
import io.github.mr3zee.artlibrary.library.sharing.SharingSwitches as Switches
import io.github.mr3zee.artlibrary.library.sharing.VisibleFacts
import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.PlayExtent
import io.github.mr3zee.artlibrary.library.v1.SharedPose
import io.github.mr3zee.artlibrary.library.v1.SharingSwitches
import io.github.mr3zee.artlibrary.library.v1.Venue
import io.github.mr3zee.artlibrary.library.v1.VideoMedium
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.presence
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import org.jetbrains.exposed.v1.core.Table
import org.junit.jupiter.api.AfterAll

/** One test for each row of the table at [VisibleFacts]. */
class VisibleFactsTest {
    companion object {
        private val server = TestServer(instanceWings = Wings.entries.toSet())
        private val accounts = AtomicInteger()

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    /** One item on a shelf, which stands between two others. */
    private class Room(val calls: AccountCalls, val sharing: SharingCalls, val item: String, val next: String, val shelf: String) {
        suspend fun get() = calls.get().items.single { it.id == item }
    }

    private suspend fun room(kind: ItemKind): Room {
        val wing = when (kind) {
            ItemKind.BOOK -> Wing.BOOKS
            ItemKind.GAME -> Wing.GAMES
            else -> Wing.VIDEO
        }
        val account = server.registerWithoutWing("facts${accounts.incrementAndGet()}").account.id
        val calls = AccountCalls(server.library, account, wing).also { it.openWing() }
        val shelf = calls.get().shelves.single().id
        val items = List(3) { index -> calls.addItem(shelf(shelf), index, itemKind = kind).itemId }
        return Room(calls, SharingCalls(server.sharing, account, wing).also { it.confirm() }, items[1], items[2], shelf)
    }

    /**
     * Saves three values of one fact, one after the other, and looks at each one with all 32 combinations of the switches.
     *
     * - When all [needed] switches are on, each value gives the friend another answer and another version.
     * - When one of them is off, all values give the same bytes and the same version. The first value is "absent", so a friend sees no hidden fact.
     */
    private suspend fun Room.check(vararg needed: (SharingSwitches) -> Boolean, save: suspend Room.(Int) -> Unit) {
        val answers = List(3) { value ->
            save(value)
            ALL_SWITCHES.map { switches ->
                sharing.setSwitches(switches)
                val visit = sharing.visit()
                assertEquals(calls.get().visible("Name", switches), visit.library)
                visit.version to sharing.answersForFriends()
            }
        }
        for ((index, switches) in ALL_SWITCHES.withIndex()) {
            val expected = if (needed.all { it(switches) }) 3 else 1
            assertEquals(expected, answers.map { it[index].first }.distinct().size, "The versions with $switches")
            assertEquals(expected, answers.map { it[index].second }.distinct().size, "The answers with $switches")
        }
    }

    private val ratings = SharingSwitches::showRatings
    private val dates = SharingSwitches::showDates
    private val reviews = SharingSwitches::showReviews
    private val progress = SharingSwitches::showProgress

    /** One line of the item, with the other facts of its kind. */
    private suspend fun Room.line(season: Int? = null) = calls.addRead(item, content(null), season).experienceId

    // Always.

    @Test
    fun theStatusIsAlwaysVisible() = runBlocking {
        val statuses = listOf(BuiltInStatus.NOT_STARTED, BuiltInStatus.WAITING, BuiltInStatus.DROPPED)
        room(ItemKind.SERIES).check { calls.setStatus(item, builtIn(statuses[it])) }
        room(ItemKind.GAME).check { calls.setStatus(item, builtIn(listOf(BuiltInStatus.NOT_STARTED, BuiltInStatus.ENDLESS, BuiltInStatus.DROPPED)[it])) }
        val room = room(ItemKind.BOOK)
        val custom = List(3) { room.calls.createStatus("Status $it", "#aabbcc").statusId }
        room.check { calls.setStatus(item, custom(custom[it])) }
    }

    @Test
    fun theFormatIsAlwaysVisible() = runBlocking {
        room(ItemKind.BOOK).check { calls.setFormat(item, listOf(null, BookFormat.PAPER, BookFormat.EBOOK)[it]) }
    }

    @Test
    fun thePoseIsAlwaysVisible() = runBlocking {
        for (kind in listOf(ItemKind.BOOK, ItemKind.FILM, ItemKind.GAME)) {
            room(kind).check { calls.moveItem(item, shelf(shelf), 1, listOf(STANDING, FACE_OUT, NEW_STACK)[it]) }
        }
    }

    @Test
    fun theCropsAreAlwaysVisible() = runBlocking {
        val parts = listOf(null, crop(1, 2, 5_000), crop(1, 3, 5_000))
        room(ItemKind.FILM).check { number -> calls.setCrops(item, parts[number]?.let { crops(it) }) }
        room(ItemKind.BOOK).check { number -> calls.setCrops(item, parts[number]?.let { crops(lying = it) }) }
        room(ItemKind.SERIES).check { number -> calls.setCrops(item, parts[number]?.let { crops(poster = it) }) }
        val fronts = listOf(null, front(1, 2, 5_000), front(1, 3, 5_000))
        room(ItemKind.SERIES).check { number -> calls.setCrops(item, fronts[number]?.let { crops(front = it) }) }
        // The same numbers for another place or for another picture are another fact.
        val room = room(ItemKind.FILM)
        val part = crop(1, 2, 5_000)
        val versions = listOf(crops(part), crops(lying = part), crops(poster = part), crops(poster = part, key = "cover-2")).map {
            room.calls.setCrops(room.item, it)
            room.sharing.visit().version
        }
        assertEquals(versions.size, versions.distinct().size)
    }

    @Test
    fun theCopiesAreAlwaysVisible() = runBlocking {
        val pc = gameCopy("PC", "DIGITAL", store = "GOG")
        val values = listOf(
            // The main copy, each of its values, and the other copies.
            listOf(games(null), games(pc), games(gameCopy("PC", "DIGITAL", store = "STEAM"))),
            listOf(games(pc), games(gameCopy("PC", "BIG_BOX")), games(gameCopy("PC", "DVD_CASE"))),
            listOf(games(gameCopy("OTHER", "OTHER", own = "Vectrex" to "VX")), games(gameCopy("OTHER", "OTHER", own = "Vectrex 2" to "VX")), games(gameCopy("OTHER", "OTHER", own = "Vectrex" to "VY"))),
            listOf(games(pc), games(pc, gameCopy("SWITCH", "CARD_CASE")), games(pc, gameCopy("SWITCH", "DIGITAL"))),
        )
        for (copies in values) room(ItemKind.GAME).check { calls.setCopies(item, copies[it], get().copies()) }
        val videos = listOf(videos(), videos(VideoMedium.DVD), videos(VideoMedium.DVD, VideoMedium.VHS))
        for (kind in listOf(ItemKind.FILM, ItemKind.SERIES)) room(kind).check { calls.setCopies(item, videos[it], get().copies()) }
    }

    /** The number of the lines shows how often the owner read a book, also with all switches off (P-042). */
    @Test
    fun theNumberAndTheSeasonOfTheLinesAreAlwaysVisible() = runBlocking {
        room(ItemKind.BOOK).check { if (it > 0) line() }
        room(ItemKind.SERIES).check { index ->
            for (experience in get().experiences) calls.crossOutRead(experience.id)
            line(listOf(null, 0, 1)[index])
        }
    }

    // With a switch.

    private val quarters = listOf(null, 4, 40)
    private val texts = listOf(null, "Good", "Bad")

    @Test
    fun theFactsOfALineHaveTheirSwitches() = runBlocking {
        for (kind in listOf(ItemKind.BOOK, ItemKind.FILM, ItemKind.SERIES, ItemKind.GAME)) {
            val room = room(kind)
            val line = room.line()
            room.check(dates) { calls.updateRead(line, content(listOf(null, "2020", "2021-05")[it])) }
            room.check(ratings) { calls.updateRead(line, content(null, quarters[it])) }
            room.check(reviews) { calls.updateRead(line, content(null, review = texts[it])) }
        }
    }

    @Test
    fun thePlaceOfAShowingIsWithTheDates() = runBlocking {
        val film = room(ItemKind.FILM)
        val line = film.line()
        film.check(dates) { calls.updateRead(line, content(null, venue = listOf(null, Venue.CINEMA, Venue.HOME)[it])) }
        val series = room(ItemKind.SERIES)
        val season = series.line(season = 2)
        series.check(dates) { calls.updateRead(season, content(null, venue = listOf(null, Venue.CINEMA, Venue.ELSEWHERE)[it])) }
    }

    @Test
    fun theFactsOfAPlayAreWithTheProgress() = runBlocking {
        val room = room(ItemKind.GAME)
        val line = room.line()
        room.check(progress) { calls.updateRead(line, content(null, extent = listOf(null, PlayExtent.STORY, PlayExtent.EVERYTHING)[it])) }
        room.check(progress) { calls.updateRead(line, content(null, minutes = listOf(null, 0, 90)[it])) }
        room.check(progress) { calls.setTotalMinutes(item, listOf(null, 0, 6_000)[it], get().run { if (presence.hasTotalMinutes) totalMinutes else null }) }
    }

    @Test
    fun theOpinionOfAnItemHasTheSwitchesOfItsValues() = runBlocking {
        for (kind in listOf(ItemKind.BOOK, ItemKind.SERIES, ItemKind.GAME)) {
            room(kind).check(ratings) { index -> calls.setOpinion(item, quarters[index]?.let { opinion(it) }) }
            room(kind).check(reviews) { index -> calls.setOpinion(item, texts[index]?.let { opinion(review = it) }) }
        }
    }

    @Test
    fun theEpisodesAreWithTheProgress() = runBlocking {
        room(ItemKind.SERIES).check(progress) { calls.setEpisodes(item, 1, listOf(0, 1, 5)[it], get().episodesSeen(1)) }
    }

    /** "Not finished" tells where the owner is, so it needs the progress and the switch of its value. No episode is seen here, so the season alone shows nothing. */
    @Test
    fun theOpinionOfASeasonNeedsTwoSwitches() = runBlocking {
        room(ItemKind.SERIES).check(progress, ratings) { index -> calls.setOpinion(item, quarters[index]?.let { opinion(it) }, ofSeason = 1) }
        room(ItemKind.SERIES).check(progress, reviews) { index -> calls.setOpinion(item, texts[index]?.let { opinion(review = it) }, ofSeason = 1) }
    }

    @Test
    fun theCartHasItsSwitch() = runBlocking {
        room(ItemKind.GAME).check(SharingSwitches::showWishlist) { if (it > 0) calls.addItem(CART, 0) }
    }

    // Never.

    /** No combination of the switches shows them, and `federation` sees no change at all. */
    @Test
    fun whatOnlyTheOwnerSeesChangesNothing() = runBlocking {
        val room = room(ItemKind.SERIES)
        val line = room.calls.addRead(room.item, content("2020", 40, "Good", Venue.HOME), 1).experienceId
        room.calls.setOpinion(room.item, opinion(16, "Slow"), ofSeason = 2)
        suspend fun answers() = ALL_SWITCHES.map { room.sharing.setSwitches(it); room.sharing.answersForFriends() }
        val before = answers()
        val counter = room.sharing.counter()
        val texts = listOf("Notes", "Other notes", null)
        val changes = buildList<suspend () -> Unit> {
            for (text in texts) add { room.calls.setPrivateNotes(room.item, text) }
            for (text in texts) add { room.calls.setPrivateNotes(room.item, text, ofSeason = 2) }
            // A season with only notes.
            for (text in texts) add { room.calls.setPrivateNotes(room.item, text, ofSeason = 7) }
            // The time of AddItem, and the numbers that no answer has.
            add { server.execute("UPDATE item SET added_at = now() - interval '1 year' WHERE id = '${room.item}'") }
            add { server.execute("UPDATE item SET position = position * 7 + 3, hand_position = NULL WHERE shelf_id = '${room.shelf}'") }
        }
        for ((index, change) in changes.withIndex()) {
            change()
            assertEquals(counter, room.sharing.counter(), "$index")
        }
        assertEquals(before, answers())
        assertTrue(line.isNotEmpty())
    }

    /** For a friend, a crossed-out line is a deleted one, and rubbing it out changes nothing. */
    @Test
    fun aCrossedOutLineIsAnAbsentOne() = runBlocking {
        val room = room(ItemKind.SERIES)
        suspend fun answers() = ALL_SWITCHES.map { room.sharing.setSwitches(it); room.sharing.answersForFriends() }
        val without = answers()
        room.calls.crossOutRead(room.calls.addRead(room.item, content("2020", 40, "Good", Venue.HOME), 1).experienceId)
        for (season in listOf(null, 2)) {
            room.calls.setOpinion(room.item, opinion(16, "Slow"), season)
            room.calls.setOpinion(room.item, null, season)
            room.calls.setPrivateNotes(room.item, "Notes", season)
            room.calls.setPrivateNotes(room.item, null, season)
        }
        assertEquals(5, room.get().crossedOut.size)
        // The first line of a series can change its status, which is visible.
        room.calls.setStatus(room.item, builtIn(BuiltInStatus.NOT_STARTED))
        assertEquals(without, answers())
        val counter = room.sharing.counter()
        for (line in room.get().crossedOut) room.calls.rubOutLine(line.id)
        assertEquals(counter, room.sharing.counter())
        assertEquals(without, answers())
    }

    /** Between two items of a stack, a hidden item leaves no gap. The same ID of a stack at two times would tell that a hidden item kept it. */
    @Test
    fun aHiddenItemInAStackLeavesNoTrace() = runBlocking {
        val room = room(ItemKind.FILM)
        with(room.calls) {
            val stack = listOf(room.item) + List(3) { addItem(shelf(room.shelf), 2 + it, itemKind = ItemKind.FILM).itemId }
            moveItem(stack[0], shelf(room.shelf), 1, NEW_STACK)
            for (index in 1..3) moveItem(stack[index], shelf(room.shelf), 1 + index, onStackOf(stack[index - 1]))
            suspend fun poses() = room.sharing.visit().library.items.map { it.pose }
            val (standing, lying, above) = listOf(SharedPose.STANDING, SharedPose.LYING, SharedPose.ON_ITEM_BEFORE)
            assertEquals(listOf(standing, lying, above, above, above, standing), poses())
            // The item at the bottom, and one in the middle.
            for (id in listOf(stack[0], stack[2])) room.sharing.setHidden(id)
            assertEquals(listOf(standing, lying, above, standing), poses())
            // A page that starts in the stack knows the item before it.
            assertEquals(listOf(above, standing), room.sharing.items(stack[1]).items.map { it.pose })
            val hidden = room.sharing.answersForFriends()
            for (id in listOf(stack[0], stack[2])) deleteItem(id)
            assertEquals(hidden, room.sharing.answersForFriends())
            assertEquals(listOf(standing, lying, above, standing), poses())
        }
    }

    /** No call gives one stack to two shelves. If the database has it, the first item of a shelf still lies on the board. */
    @Test
    fun aStackEndsWithItsShelf() = runBlocking {
        val room = room(ItemKind.GAME)
        with(room.calls) {
            val second = createShelf("Second", 1).shelfId
            val item = addItem(shelf(second), 0, itemKind = ItemKind.GAME).itemId
            val last = get().shelves.first().itemIds.last()
            moveItem(last, shelf(room.shelf), 2, NEW_STACK)
            moveItem(item, shelf(second), 0, NEW_STACK)
            assertEquals(1, server.update("UPDATE item SET stack_id = (SELECT stack_id FROM item WHERE id = '$last') WHERE id = '$item'"))
            val (standing, lying) = SharedPose.STANDING to SharedPose.LYING
            assertEquals(listOf(standing, standing, lying, lying), room.sharing.visit().library.items.map { it.pose })
            assertEquals(listOf(lying), room.sharing.items(last).items.map { it.pose })
        }
    }

    // The table of the facts.

    /** A new column fails here until somebody decides who sees it. */
    @Test
    fun eachColumnHasARule() {
        fun Table.others(facts: List<Any>) = columns.filter { it !in facts }.map { it.name }.toSet()
        // The place, the pose, and the ID of the catalog are in `VisibleItems`. A friend sees none of the last ones.
        assertEquals(
            setOf("id", "account_id", "wing", "record_id", "shelf_id", "position", "stack_id", "face_out") +
                setOf("added_at", "hidden", "crated", "crated_from_shelf_id", "crated_from_position", "hand_position"),
            ItemTable.others(VisibleFacts.FACTS_OF_ITEM),
        )
        assertEquals(setOf("id", "item_id", "kind", "sequence"), ExperienceTable.others(VisibleFacts.FACTS_OF_LINE))
        assertEquals(setOf("item_id"), SeasonProgressTable.others(VisibleFacts.FACTS_OF_SEASON))
        assertEquals(setOf("item_id", "kind", "position"), HoldingTable.others(VisibleFacts.FACTS_OF_COPY))
        // Also a column that the code of the service doesn't have.
        for (table in listOf(ItemTable, ExperienceTable, SeasonProgressTable, HoldingTable)) {
            val stored = server.select("SELECT column_name FROM information_schema.columns WHERE table_name = '${table.tableName}'") { it.getString(1) }
            // Always `SERIES`, for a foreign key.
            val onlyInDatabase = if (table == SeasonProgressTable) setOf("kind") else emptySet()
            assertEquals(stored.toSet() - onlyInDatabase, table.columns.map { it.name }.toSet(), table.tableName)
        }
    }

    @Test
    fun aColumnWithoutARuleStopsTheVisit() {
        val facts = VisibleFacts(Switches(true, true, true, true, true), Wings.GAMES)
        for (column in listOf(ItemTable.addedAt, ItemTable.hidden, ItemTable.stackId, ExperienceTable.id, PrivateNotesTable.text, CrossedOutLineTable.text)) {
            assertFailsWith<IllegalStateException>(column.name) { facts.shows(column) }
        }
    }
}
