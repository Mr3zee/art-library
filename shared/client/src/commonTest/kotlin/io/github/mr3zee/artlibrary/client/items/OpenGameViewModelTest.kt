package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.GamePart
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.library.parsePlayTime
import io.github.mr3zee.artlibrary.client.library.playTimeText
import io.github.mr3zee.artlibrary.client.library.writePlayTime
import io.github.mr3zee.artlibrary.domain.ExperienceLimits
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest

class OpenGameViewModelTest {
    private val console = GameEdition(GamePlatform.PLAYSTATION_2, GameCase.DVD_CASE)
    private val pc = GameEdition(GamePlatform.PC, GameCase.DIGITAL)
    private val part = GamePart("Moth Lantern: Second Night", GamePartKind.EXPANSION)

    private class Game(val room: ItemRoom, val model: OpenGameViewModel) {
        val state get() = model.state.value
        val parts get() = checkNotNull(state.parts)
        val problem get() = state.problem?.message?.id
        fun play(time: String, extent: PlayExtent? = null) {
            model.writeEntry()
            model.chooseExtent(extent)
            model.typeTime(time)
            model.saveEntry()
        }
    }

    private suspend fun TestScope.game(onCart: Boolean = false): Game {
        val room = ItemRoom(this, ItemKind.GAME)
        room.add(RecordDetails.Game(editions = listOf(console, pc), parts = listOf(part)), onCart)
        return Game(room, room.game().apply { pullOut(room.itemId) })
    }

    @Test
    fun aPlayHasHoursAndAnExtent() = runTest {
        val game = game()
        game.play("12:30", PlayExtent.STORY)
        assertEquals(750 to PlayExtent.STORY, game.room.saved().reads.single().let { it.minutes to it.extent })
        val facts = game.state.card?.lines?.single()?.facts
        assertEquals("client.game.hours-and-minutes" to "client.game.story", facts?.time?.id to facts?.extent?.id)
        assertNull(facts?.venue)
        game.model.editEntry(game.room.saved().reads.single().id)
        assertEquals("12:30", game.state.card?.entry?.time)
        game.model.typeTime("a lot")
        assertNull(game.state.card?.entry?.timeProblem)
        game.model.saveEntry()
        assertEquals("client.game.wrong-time", game.state.card?.entry?.timeProblem?.id)
        game.model.typeTime("100001")
        assertEquals("client.game.time-limit", game.state.card?.entry?.timeProblem?.id)
        assertEquals(750, game.room.saved().reads.single().minutes)
    }

    /** P-162. The number that the user wrote wins, also when it is smaller than the sum. */
    @Test
    fun theTotalIsTheOwnNumberOrElseTheSumOfThePlays() = runTest {
        val game = game()
        assertNull(game.parts.total)
        game.play("2")
        game.play("")
        game.play("1.5")
        assertEquals(playTimeText(210), game.parts.total)
        assertEquals(false, game.parts.isOwnTotal)
        game.model.openTotal()
        assertEquals("", game.parts.totalDraft?.text)
        game.model.typeTotal("much")
        assertEquals("client.game.wrong-time", game.parts.totalDraft?.problem?.id)
        game.model.saveTotal()
        game.model.typeTotal("3")
        game.model.saveTotal()
        assertEquals(playTimeText(180) to true, game.parts.total to game.parts.isOwnTotal)
        game.play("50")
        assertEquals(playTimeText(180), game.parts.total)
        // A crossed-out play doesn't count.
        game.model.openTotal()
        game.model.typeTotal(" ")
        game.model.saveTotal()
        assertEquals(playTimeText(210 + 3_000), game.parts.total)
        game.model.crossOut(game.room.saved().reads.single { it.minutes == 3_000 }.id)
        assertEquals(playTimeText(210), game.parts.total)
        assertNull(game.parts.totalDraft)
    }

    @Test
    fun aTotalOfAnotherDeviceStopsTheSaveOnce() = runTest {
        val game = game()
        game.model.openTotal()
        game.model.typeTotal("5")
        game.room.other.setTotalMinutes(game.room.itemId, SetTotalMinutesRequest(60))
        game.model.saveTotal()
        assertEquals("client.item.changed", game.problem)
        assertEquals(playTimeText(60) to "5", game.parts.total to game.parts.totalDraft?.text)
        game.model.saveTotal()
        assertEquals(300, game.room.saved().ownTotalMinutes)
    }

    /** The total time is a text of the game too. A field that only is open isn't. */
    @Test
    fun aTotalThatIsNotSavedStaysInTheCrate() = runTest {
        for ((typed, reason) in listOf("5" to "client.game.crated-with-text", null to "client.game.crated-elsewhere")) {
            val game = game()
            game.model.openTotal()
            typed?.let(game.model::typeTotal)
            game.room.other.putInCrate(game.room.itemId, game.room.other.getLibrary().crate.map { it.item.id })
            game.room.store.refresh()
            assertEquals(reason, game.state.whyClosed?.id)
        }
    }

    @Test
    fun theCopiesHaveOneMainCopy() = runTest {
        val game = game()
        val (disc, steam) = GameCopy(console) to GameCopy(pc, GameStore.STEAM)
        assertEquals(listOf(console, pc), game.parts.editions)
        assertEquals(listOf(part), game.parts.additions)
        game.model.addCopy(disc)
        game.model.addCopy(steam)
        assertEquals(disc to listOf(steam), game.parts.mainCopy to game.parts.copies)
        assertEquals(emptyList(), game.parts.editions)
        game.model.addCopy(steam)
        assertEquals("client.game.copy-twice", game.problem)
        // The two copies change places.
        game.model.chooseMainCopy(steam)
        assertEquals(steam to listOf(disc), game.room.saved().run { edition to gameCopies })
        // A press on the sign of the platform replaces the edition.
        game.model.chooseMainCopy(GameCopy(pc, GameStore.GOG))
        assertEquals(GameCopy(pc, GameStore.GOG) to listOf(disc), game.room.saved().run { edition to gameCopies })
        game.model.removeCopy(disc)
        game.model.chooseMainCopy(null)
        assertEquals(null to emptyList(), game.room.saved().run { edition to gameCopies })
    }

    @Test
    fun aCopyForAnUnknownPlatformNeedsANameAndACode() = runTest {
        val game = game(onCart = true)
        fun own(name: String, code: String) = GameCopy(GameEdition(GamePlatform.OTHER, GameCase.BIG_BOX, OwnPlatform(name, code)))
        for (wrong in listOf(own("", "AMI"), own("Amiga", "A"), own("Amiga", "PS2"))) {
            game.model.addCopy(wrong)
            assertEquals("client.game.copy-wrong", game.problem)
        }
        // A copy can change on the cart too.
        game.model.addCopy(own(" Amiga ", "ami"))
        assertEquals(own("Amiga", "AMI"), game.room.saved().edition)
        for (platform in GamePlatform.entries.filter { it.code != null }) for (case in GameCase.entries) game.model.addCopy(GameCopy(GameEdition(platform, case)))
        assertEquals("client.game.copy-limit" to ExperienceLimits.MAX_HOLDINGS, game.problem to game.parts.copies.size)
    }

    @Test
    fun hoursHaveSeveralForms() {
        val times = mapOf("12" to 720, "12.5" to 750, "12,25" to 735, "0:05" to 5, " 1.1 " to 66, "0" to 0, "100000" to ExperienceLimits.MINUTES.last)
        for ((text, minutes) in times) assertEquals(minutes, parsePlayTime(text).valueOrNull(), text)
        for (text in listOf("", "1:60", "1:5", "-1", "1.234", "12h", "100001", "9999999", "99999999")) assertNull(parsePlayTime(text).valueOrNull(), text)
        assertTrue((0..200).all { parsePlayTime(writePlayTime(it)).valueOrNull() == it })
        assertEquals(listOf("client.game.minutes", "client.game.hours", "client.game.hours"), listOf(5L, 0L, 60L).map { playTimeText(it).id })
    }
}
