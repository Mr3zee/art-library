package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.domain.Wing as Wings
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.CrossedOutKind
import io.github.mr3zee.artlibrary.library.v1.GetSharedOutlineResponse
import io.github.mr3zee.artlibrary.library.v1.SharedOutline
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.presence
import java.security.MessageDigest
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import kotlinx.io.bytestring.ByteString
import kotlinx.io.readByteArray
import kotlinx.rpc.grpc.marshaller.grpcMarshallerOf
import kotlinx.rpc.internal.utils.ExperimentalRpcApi
import org.junit.jupiter.api.AfterAll

/** The private notes in the bytes of a message. */
private val PRIVATE_NOTES_HEX = RandomOwner.PRIVATE_NOTES.encodeToByteArray().toHexString()

/** The rules of "Hidden data" in `docs/federation.md`, on random libraries. A failure shows the seed. */
class SharedLibraryPropertyTest {
    companion object {
        private val server = TestServer(instanceWings = Wings.entries.toSet())

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    private class Owner(val calls: AccountCalls, val sharing: SharingCalls, val random: Random) {
        val actions = RandomOwner(random, calls, sharing)
    }

    /** The owners take turns in the three wings, so each rule here holds for each wing. */
    private suspend fun owner(name: String, seed: Int): Owner {
        val account = server.register("$name$seed").account.id
        val wing = listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES)[seed % 3]
        val calls = AccountCalls(server.library, account, wing)
        if (wing != Wing.BOOKS) {
            calls.openWing()
            server.share(account, wing, true)
        }
        return Owner(calls, SharingCalls(server.sharing, account, wing), Random(seed))
    }

    @OptIn(ExperimentalRpcApi::class)
    private fun GetSharedOutlineResponse.hash(): ByteString {
        val bytes = grpcMarshallerOf<SharedOutline>().encode(outline).readByteArray()
        return ByteString(MessageDigest.getInstance("SHA-256").digest(bytes).copyOf(16))
    }

    /** Without this rule, the seed in the message of a failure doesn't help. */
    @Test
    fun sameSeedGivesSameActions() = runBlocking {
        val (first, second) = List(2) { run ->
            val owner = owner("repeat$run-", seed = 7)
            repeat(200) { owner.actions.act() }
            val library = owner.calls.get()
            val hidden = library.itemsInOrder().map { it.hidden }
            owner.actions.log to listOf(library.revision, library.shelves.map { it.name to it.itemIds.size }, hidden)
        }
        assertEquals(200, first.first.size)
        assertEquals(first, second)
    }

    @Test
    fun answerWithHiddenItemsEqualsAnswerAfterTheirDelete() = runBlocking {
        var hiddenItems = 0
        for (seed in 1..32) with(owner("delete", seed)) {
            repeat(60) { actions.act() }
            for (item in calls.get().itemsInOrder()) if (random.nextInt(4) == 0) sharing.setHidden(item.id)
            val withHidden = sharing.visit()
            val hidden = calls.get().itemsInOrder().filter { it.hidden }.map { it.id }.shuffled(random)
            hiddenItems += hidden.size

            for (id in hidden) calls.deleteItem(id)
            val afterDelete = sharing.visit()
            assertEquals(afterDelete.library.itemBytes, withHidden.library.itemBytes, "seed $seed")
            assertEquals(afterDelete.outline.outline, withHidden.outline.outline, "seed $seed")
            assertEquals(afterDelete.version, withHidden.version, "seed $seed")
            // The hash covers the bytes that the service sent.
            assertEquals(withHidden.outline.hash(), withHidden.version, "seed $seed")
        }
        assertTrue(hiddenItems > 50, "$hiddenItems")
    }

    /** The answers for a friend are the same bytes before and after the crate is emptied. Not even the counter tells `federation` about it. */
    @Test
    fun answerWithCratedItemsEqualsAnswerAfterTheirDelete() = runBlocking {
        var cratedItems = 0
        var reviews = 0
        for (seed in 1..40) with(owner("crate", seed)) {
            repeat(60) { actions.act() }
            for (item in calls.get().itemsInOrder()) if (random.nextInt(3) == 0) calls.putInCrate(item.id)
            val before = sharing.answers()
            val counter = sharing.counter()
            assertEquals(calls.get().visible("Name", sharing.settings().switches), sharing.visit().library, "seed $seed")

            val crated = calls.get().crate.items.map { it.item }
            cratedItems += crated.size
            reviews += crated.count { item -> !item.hidden && item.experiences.any { it.content.presence.hasReview } }
            for (part in crated.map { it.id }.shuffled(random).chunked(3)) calls.emptyCrate(part)
            assertEquals(0, calls.get().crate.items.size)
            assertEquals(before, sharing.answers(), "seed $seed")
            assertEquals(counter, sharing.counter(), "seed $seed")
        }
        assertTrue(cratedItems > 50 && reviews > 5, "$cratedItems, $reviews")
    }

    /** The answers for a friend are the same bytes before and after the old shelves and the cut statuses go away for good. */
    @Test
    fun answerWithOldShelvesAndCutStatusesEqualsAnswerAfterTheirDelete() = runBlocking {
        var oldShelves = 0
        var cutStatuses = 0
        for (seed in 1..40) with(owner("old", seed)) {
            repeat(60) { actions.act() }
            // Two more shelves with books and a status with books, so that each library has something to throw away.
            for (name in listOf("Old", "Older")) {
                val shelf = calls.createShelf(name, 1).shelfId
                val item = calls.addItem(shelf(shelf), 0).itemId
                val status = calls.createStatus(name, "#aabbcc").statusId
                calls.setStatus(item, custom(status))
                if (calls.get().cutStatuses.statuses.size < 20) calls.deleteStatus(status, BuiltInStatus.FINISHED)
                val library = calls.get()
                if (library.oldShelves.shelves.size < 10) calls.deleteShelf(shelf, library.shelves.first { it.id != shelf }.id)
            }
            val library = calls.get()
            val before = sharing.answers()
            val counter = sharing.counter()
            assertEquals(library.visible("Name", sharing.settings().switches), sharing.visit().library, "seed $seed")

            for (old in library.oldShelves.shelves.shuffled(random)) calls.deleteOldShelf(old.id)
            for (cut in library.cutStatuses.statuses.shuffled(random)) calls.deleteCutStatus(cut.id)
            oldShelves += library.oldShelves.shelves.size
            cutStatuses += library.cutStatuses.statuses.size
            assertEquals(0, calls.get().let { it.oldShelves.shelves.size + it.cutStatuses.statuses.size })
            assertEquals(before, sharing.answers(), "seed $seed")
            assertEquals(counter, sharing.counter(), "seed $seed")
        }
        assertTrue(oldShelves > 50 && cutStatuses > 50, "$oldShelves, $cutStatuses")
    }

    /** The answers for a friend are the same bytes with a crossed-out line and after it is rubbed out. Not even the counter tells `federation` about it (P-125). */
    @Test
    fun answerWithCrossedOutLinesEqualsAnswerAfterTheirDelete() = runBlocking {
        val rubbedOut = mutableMapOf<CrossedOutKind, Int>()
        for (seed in 1..25) with(owner("lines", seed)) {
            repeat(60) { actions.act() }
            for (item in calls.get().itemsInOrder()) {
                for (read in item.experiences) if (random.nextBoolean()) calls.crossOutRead(read.id)
                if (item.presence.hasOpinion && random.nextBoolean()) calls.setOpinion(item.id, null)
                if (item.presence.hasPrivateNotes && random.nextBoolean()) calls.setPrivateNotes(item.id, null)
            }
            val before = sharing.answers()
            val counter = sharing.counter()
            assertEquals(calls.get().visible("Name", sharing.settings().switches), sharing.visit().library, "seed $seed")
            for (line in calls.get().itemsInOrder().flatMap { it.crossedOut }.shuffled(random)) {
                calls.rubOutLine(line.id)
                rubbedOut.merge(line.kind, 1, Int::plus)
                assertEquals(counter, sharing.counter(), "seed $seed")
            }
            assertEquals(before, sharing.answers(), "seed $seed")
        }
        assertTrue(CrossedOutKind.entries.all { it.number == 0 || rubbedOut.getOrDefault(it, 0) > 10 }, "$rubbedOut")
    }

    /** The order of the reads comes from the hidden dates, so this test changes only the reads that are alone. */
    @Test
    fun answerWithoutDatesDoesNotShowAMissingDate() = runBlocking {
        var changed = 0
        for (seed in 1..20) with(owner("dates", seed)) {
            repeat(80) { actions.act() }
            sharing.setSwitches(switches(dates = false))
            val before = sharing.visit()
            for (item in calls.get().itemsInOrder().filter { it.experiences.size == 1 }) {
                val content = item.experiences.single().content
                calls.updateRead(item.experiences.single().id, content(
                    date = if (content.presence.hasDate) null else "2022",
                    ratingQuarters = if (content.presence.hasRatingQuarters) content.ratingQuarters else null,
                    review = if (content.presence.hasReview) content.review else null,
                    venue = if (content.presence.hasVenue) content.venue else null,
                    extent = if (content.presence.hasExtent) content.extent else null,
                    minutes = if (content.presence.hasMinutes) content.minutes else null,
                ))
                changed++
            }
            val after = sharing.visit()
            assertEquals(before.library.itemBytes, after.library.itemBytes, "seed $seed")
            assertEquals(before.version, after.version, "seed $seed")
        }
        assertTrue(changed > 10, "$changed")
    }

    /** With both switches off, the answer for a library with opinions equals the answer after the delete of all opinions. */
    @Test
    fun answerWithoutRatingsAndReviewsDoesNotShowAnOpinion() = runBlocking {
        var deleted = 0
        for (seed in 1..10) with(owner("opinions", seed)) {
            repeat(80) { actions.act() }
            sharing.setSwitches(switches(ratings = false, reviews = false))
            val before = sharing.visit()
            for (item in calls.get().itemsInOrder().filter { it.presence.hasOpinion }) {
                calls.setOpinion(item.id, null)
                deleted++
            }
            val after = sharing.visit()
            assertEquals(before.library.itemBytes, after.library.itemBytes, "seed $seed")
            assertEquals(before.outline.outline, after.outline.outline, "seed $seed")
            assertEquals(before.version, after.version, "seed $seed")
        }
        assertTrue(deleted > 10, "$deleted")
    }

    /** The answers for a friend are the same bytes without the private notes of all items, also of the hidden ones. */
    @Test
    fun answerDoesNotShowPrivateNotes() = runBlocking {
        var deleted = 0
        var ofSeasons = 0
        for (seed in 1..35) with(owner("notes", seed)) {
            repeat(80) { actions.act() }
            val before = sharing.answers()
            assertFalse(before.any { PRIVATE_NOTES_HEX in it.toByteArray().toHexString() }, "seed $seed")
            for (item in calls.get().items.filter { it.presence.hasPrivateNotes }) {
                calls.setPrivateNotes(item.id, null)
                deleted++
            }
            for (item in calls.get().items) for (season in item.seasons.filter { it.presence.hasPrivateNotes }) {
                calls.setPrivateNotes(item.id, null, season.season)
                ofSeasons++
            }
            assertEquals(before, sharing.answers(), "seed $seed")
        }
        assertTrue(deleted > 20 && ofSeasons > 5, "$deleted, $ofSeasons")
    }

    /**
     * Until step M6 of `docs/media-model.md`, friends get none of the facts that came with films, series, and games. The answers are the same bytes after all
     * of them are gone.
     */
    @Test
    fun answerDoesNotShowTheFactsOfFilmsSeriesAndGames() = runBlocking {
        var removed = 0
        for (seed in (1..45).filter { it % 3 != 0 }) with(owner("media", seed)) {
            repeat(80) { actions.act() }
            sharing.setSwitches(switches())
            val before = sharing.answers()
            for (item in calls.get().items) {
                val id = item.id
                for (experience in item.experiences) {
                    if (experience.presence.hasSeason) server.execute("DELETE FROM experience WHERE id = '${experience.id}'")
                    server.execute("UPDATE experience SET venue = NULL, extent = NULL, minutes = NULL WHERE id = '${experience.id}'")
                    removed++
                }
                server.execute("DELETE FROM season_progress WHERE item_id = '$id'; DELETE FROM holding WHERE item_id = '$id'")
                server.execute(
                    "UPDATE item SET face_out = false, stack_id = NULL, edition_platform = NULL, edition_case = NULL, edition_store = NULL, " +
                        "total_minutes = NULL, standing_crop = NULL WHERE id = '$id'",
                )
            }
            assertEquals(before, sharing.answers(), "seed $seed")
        }
        assertTrue(removed > 50, "$removed")
    }

    @Test
    fun versionChangesExactlyWhenTheVisibleLibraryChanges() = runBlocking {
        val onlyForOwner = listOf("private notes", "season notes", "empty", "rub out", "write notes again", "throw away")
        val counts = mutableMapOf<Pair<String, Boolean>, Int>()
        for (seed in 1..14) with(owner("version", seed)) {
            val seen = mutableMapOf<ByteString, SharedLibrary>()
            var before = sharing.visit()
            var revision = calls.get().revision
            repeat(100) { step ->
                val action = actions.act()
                val message = "seed $seed, step $step, ${actions.log.last()}"
                val after = sharing.visit()
                val library = calls.get()
                val expected = library.visible("Name", sharing.settings().switches)
                assertEquals(expected, after.library, message)
                assertEquals(before.library == after.library, before.version == after.version, message)
                assertEquals(after.library, seen.getOrPut(after.version) { after.library }, message)
                // The switches are the only change here that keeps the revision, and the changes of data that only the owner sees
                // the only ones that keep the counter.
                val changes = when (action) {
                    "switch" -> 1
                    // The book goes into the crate, and then it falls. The friends see only the first step.
                    "remove" -> 1
                    in onlyForOwner -> 0
                    else -> library.revision - revision
                }
                assertEquals(before.sharingCounter + changes, after.sharingCounter, message)
                revision = library.revision
                counts.merge(action to (before.version == after.version), 1, Int::plus)
                before = after
            }
            assertEquals(seen.size, seen.values.toSet().size)
        }
        println("Changes by the action and by \"the friend sees no difference\": ${counts.toSortedMap(compareBy { "$it" })}")
        for (action in listOf("add", "move", "hide", "switch", "remove", "read", "opinion", "crate", "take back", "cross out", "write again", "hang up", "sew", "tidy up")) {
            assertTrue(action to false in counts, action)
        }
        // No friend sees the private notes, a book in the crate, a crossed-out line, an old shelf, a cut status, or a new fact of a film, a series, or
        // a game, so this change never has another version.
        for (action in onlyForOwner + "media") assertTrue(action to true in counts && action to false !in counts, action)
        for (action in listOf("move", "hide", "switch", "remove", "read", "opinion")) assertTrue(action to true in counts, action)
    }
}
