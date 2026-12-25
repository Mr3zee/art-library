package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.deleteItem
import io.github.mr3zee.artlibrary.client.library.toRequest
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.client.unreadable
import io.github.mr3zee.artlibrary.client.library.BookcaseShape
import io.github.mr3zee.artlibrary.client.library.bookFace
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest

/** The rules that all three kinds share. Each test runs for each kind, and for the card of one season too. */
class OpenItemViewModelTest {
    private class Open(val room: ItemRoom, val model: OpenItemViewModel<*>, val season: Int?) {
        val state get() = model.state.value
        val card get() = checkNotNull(state.card)
        val entry get() = card.entry
        val problem get() = state.problem?.message?.id

        fun write(date: String, quarters: Int? = null, review: String = "") {
            model.writeEntry()
            model.typeDate(date)
            model.stampRating(quarters)
            model.typeReview(review)
        }

        fun pullOut() {
            model.pullOut(room.itemId)
            if (season != null) (model as OpenSeriesViewModel).openSeason(season)
        }

        suspend fun crateIds() = room.other.getLibrary().crate.map { it.item.id }
        suspend fun reads() = room.saved().reads.filter { it.season == season }
        suspend fun opinion() = room.saved().run { if (season == null) opinion else seasons.find { it.season == season }?.opinion }
        suspend fun notes() = room.saved().run { if (season == null) privateNotes else seasons.find { it.season == season }?.privateNotes }
    }

    private suspend fun TestScope.eachCard(onCart: Boolean = false, test: suspend Open.() -> Unit) {
        for ((kind, season) in newKinds.map { it to null } + (ItemKind.SERIES to 2)) {
            val room = ItemRoom(this, kind)
            room.add(if (kind == ItemKind.SERIES) seriesOf(1 to 3, 2 to 3) else emptyDetails(kind), onCart)
            val model = room.model()
            model.pullOut(room.itemId)
            if (season != null) (model as OpenSeriesViewModel).openSeason(season)
            Open(room, model, season).test()
            model.close()
        }
    }

    @Test
    fun addsALineAndShowsItAtOnce() = runTest {
        eachCard {
            write("march 2015", 35, " Good. ")
            assertEquals("March 2015", entry?.understoodDate)
            val gate = room.api.stop("addRead")
            model.saveEntry()
            assertTrue(entry!!.isSaving)
            assertEquals(listOf("2015-03" to false), card.lines.map { it.line.date to it.isSaved })
            val status = StatusRef.BuiltIn(if (season == null) BuiltInStatus.FINISHED else BuiltInStatus.NOT_STARTED)
            assertEquals(listOf<StatusRef>(status), state.statuses.options.filter { it.isSelected }.map { it.status })
            model.cancelEntry()
            assertEquals("client.item.still-saving", problem)
            gate.complete(Unit)
            assertNull(entry)
            assertNull(problem)
            assertEquals(listOf(ReadRequest("2015-03", 35, "Good.")), reads().map { it.toRequest() })
            assertEquals(reads(), card.lines.map { it.line })
            // A line of a season never finishes the series.
            assertEquals(status, room.saved().status)
            assertEquals(if (season == null) 35 else null, state.item?.rating?.quarters)
        }
    }

    @Test
    fun changesALineAndKeepsTheTextOfAnotherDevice() = runTest {
        eachCard {
            val id = room.other.addRead(room.itemId, ReadRequest("2020", 20, "Mine"), season).readId
            room.store.refresh()
            model.editEntry(id)
            model.typeReview("Better")
            room.other.updateRead(id, UpdateReadRequest(ReadRequest("2021", 24, "Theirs"), ReadRequest("2020", 20, "Mine")))
            model.saveEntry()
            assertEquals(listOf(ReadRequest("2020", 20, "Better")), reads().map { it.toRequest() })
            assertEquals(listOf("Theirs" to season), room.saved().crossedOut.map { it.text to it.season })

            // Without a change, nothing is sent.
            model.editEntry(id)
            model.saveEntry()
            assertNull(entry)
            assertEquals(1, room.api.count("updateRead"))
        }
    }

    @Test
    fun aLineThatAnotherDeviceRemovedBecomesANewOne() = runTest {
        eachCard {
            val id = room.other.addRead(room.itemId, ReadRequest("2020", 20, "Mine"), season).readId
            room.store.refresh()
            model.editEntry(id)
            model.typeReview("Kept")
            room.other.crossOutRead(id)
            room.store.refresh()
            assertEquals("client.item.line-removed" to "Kept", problem to entry?.review)
            assertNull(entry?.lineId)
            model.saveEntry()
            assertEquals(listOf("Kept"), reads().map { it.review })
        }
    }

    @Test
    fun aCrossedOutLineComesBackAndGoesAwayOnlyWithTwoRubs() = runTest {
        eachCard {
            write("2020", 40, "First")
            model.saveEntry()
            val id = reads().single().id
            model.crossOut(id)
            assertEquals(emptyList(), card.lines)
            // A crossed-out line doesn't count for the rating.
            assertNull(state.item?.rating)
            model.writeAgain(card.crossedOut.single().line.id)
            assertEquals(listOf(40), reads().map { it.ratingQuarters })
            assertEquals(emptyList(), card.crossedOut)

            model.crossOut(reads().single().id)
            val line = card.crossedOut.single().line.id
            model.rubOut(line)
            assertEquals(line, card.rubbingId)
            model.leaveLine()
            model.rubOut(line)
            model.openNotes()
            model.rubOut(line)
            assertEquals(1, card.crossedOut.size)
            model.rubOut(line)
            assertEquals(emptyList(), card.crossedOut)
            assertEquals(emptyList(), room.saved().crossedOut)
        }
    }

    @Test
    fun theOpinionHasNoDateAndCanBeCrossedOut() = runTest {
        eachCard {
            assertTrue(card.offersOpinion)
            assertFalse(card.offersFinish)
            model.writeOpinion()
            model.typeDate("2020")
            model.stampRating(30)
            model.typeReview("Slow")
            model.saveEntry()
            assertEquals(Opinion(30, "Slow"), opinion())
            assertEquals(StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED), room.saved().status)
            assertEquals(if (season == null) 30 else null, state.item?.rating?.quarters)
            assertFalse(card.offersOpinion)
            assertTrue(card.offersFinish)

            model.writeOpinion()
            model.stampRating(null)
            model.typeReview(" ")
            model.saveEntry()
            assertNull(opinion())
            model.writeAgain(card.crossedOut.single().line.id)
            assertEquals(Opinion(30, "Slow"), opinion())
            model.crossOutOpinion()
            assertNull(card.opinion)
        }
    }

    @Test
    fun finishedTodayTurnsTheOpinionIntoALineWithoutACrossedOutLine() = runTest {
        eachCard {
            room.other.setOpinion(room.itemId, OpinionRequest(30, "Not finished"), season)
            room.store.refresh()
            // A change that isn't saved goes into the line too.
            model.writeOpinion()
            model.typeReview("So good")
            val gate = room.api.stop("finishOpinion")
            model.finishToday("25/12/2026")
            assertNull(card.opinion)
            assertEquals(listOf("2026-12-25"), card.lines.map { it.line.date })
            assertEquals(emptyList(), card.crossedOut)
            gate.complete(Unit)
            assertNull(entry)
            assertFalse(card.offersFinish)
            assertEquals(listOf(ReadRequest("2026-12-25", 30, "So good")), reads().map { it.toRequest() })
            assertNull(opinion())
            assertEquals(emptyList(), room.saved().crossedOut)
            assertEquals(StatusRef.BuiltIn(if (season == null) BuiltInStatus.FINISHED else BuiltInStatus.NOT_STARTED), room.saved().status)
        }
    }

    @Test
    fun finishedTodayCanFailAndGoOn() = runTest {
        eachCard {
            room.other.setOpinion(room.itemId, OpinionRequest(30, "Not finished"), season)
            room.store.refresh()
            room.api.reject("finishOpinion", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
            model.finishToday("2026")
            assertEquals("Not finished", entry?.review)
            assertEquals(Opinion(30, "Not finished"), card.opinion)
            model.finishToday("2026")
            assertEquals(1, reads().size)
            assertNull(opinion())

            // The user wrote another line, and the action must not take its place.
            write("2020", review = "Open")
            model.finishToday("2027")
            assertEquals("client.item.open-line" to "Open", problem to entry?.review)
        }
    }

    @Test
    fun aLostAnswerNeverMakesTheLineTwice() = runTest {
        eachCard {
            for ((index, failure) in listOf(noConnection, unreadable).withIndex()) {
                write("201$index", review = "Once")
                room.api.lose("addRead", failure)
                room.api.reject("getLibrary", noConnection)
                model.saveEntry()
                assertEquals(ProblemKind.UNCONFIRMED, state.problem?.kind)
                model.typeReview("Twice")
                model.saveEntry()
                assertNull(entry)
                assertEquals(index + 1, reads().size)
                assertEquals("Twice", reads().first().review)
            }
        }
    }

    /** The slip about the failure stays until the user answers it, and its "Try again" does the same action. */
    @Test
    fun aFailedActionCanBeTriedAgain() = runTest {
        eachCard {
            write("2014", 20, "First")
            model.saveEntry()
            val line = reads().single().id
            val postponed = StatusRef.BuiltIn(BuiltInStatus.POSTPONED)
            val actions = listOf<Triple<String, () -> Unit, suspend () -> Boolean>>(
                Triple("setStatus", { model.setStatus(postponed) }) { room.saved().status == postponed },
                Triple("crossOutRead", { model.crossOut(line) }) { reads().isEmpty() },
                Triple("restoreLine", { model.writeAgain(card.crossedOut.single().line.id) }) { reads().size == 1 },
                Triple("addRead", { write("2015", 35); model.saveEntry() }) { reads().any { it.ratingQuarters == 35 } },
                Triple("setPrivateNotes", { model.openNotes(); model.typeNotes("Mine"); model.saveNotes() }) { notes() == "Mine" },
                Triple("createCustomStatus", { model.writeStatus(); model.typeStatusName("Lent out"); model.saveStatus() }) {
                    room.saved().status is StatusRef.Custom
                },
            )
            for ((call, act, isSaved) in actions) {
                repeat(2) { room.api.reject(call, apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE)); if (it == 0) act() else model.tryAgain() }
                assertTrue(state.canTryAgain, "$call ${room.kind}")
                assertFalse(isSaved(), "$call ${room.kind}")
                model.tryAgain()
                assertNull(state.problem, "$call ${room.kind}")
                assertFalse(state.canTryAgain, "$call ${room.kind}")
                assertTrue(isSaved(), "$call ${room.kind}")
            }
        }
    }

    /** The user can write on after the failure. The second try also works when the item is back in the room. */
    @Test
    fun aSecondTrySavesTheTextOfNow() = runTest {
        eachCard {
            write("2015", review = "First")
            room.api.reject("addRead", noConnection)
            model.saveEntry()
            model.typeReview("Later")
            assertTrue(state.canTryAgain)
            model.typeDate("no date")
            model.tryAgain()
            assertEquals("client.item.wrong-date", entry?.dateProblem?.id)
            assertEquals(emptyList(), reads())

            model.typeDate("2015")
            room.api.reject("addRead", noConnection)
            model.saveEntry()
            // A new view model gets the failure from the drafts of the room.
            val next = room.model()
            assertTrue(next.state.value.canTryAgain)
            next.tryAgain()
            assertEquals(listOf("Later"), reads().map { it.review })
            assertNull(next.state.value.problem)
            next.close()
        }
    }

    /** The item in the hand has the same size, lines, and status as on its board, also while the server saves a line. */
    @Test
    fun theOpenItemHasTheFaceOfItsBoard() = runTest {
        eachCard {
            val gate = room.api.stop("addRead")
            write("2015", 35)
            model.saveEntry()
            val face = state.item!!.face
            assertEquals(room.store.state.value.current!!.bookFace(room.itemId, BookcaseShape()), face)
            assertEquals(room.kind, face.kind)
            if (season == null) assertEquals(listOf<Int?>(35), face.reads.map { it.ratingQuarters })
            gate.complete(Unit)
        }
    }

    /** The text waits on the card, and it is there again after the item left the crate. */
    @Test
    fun anItemThatAnotherDeviceCratedClosesAndSaysWhy() = runTest {
        eachCard {
            val word = room.kind.name.lowercase()
            val from = room.saved().place
            // The room hears of it from a failed save, or when the user comes back to the page.
            for (isSaving in listOf(true, false)) {
                write("2015", review = "Too late")
                room.other.putInCrate(room.itemId, crateIds())
                if (isSaving) model.saveEntry() else room.store.refresh()
                assertNull(state.item)
                assertEquals("client.$word.crated-with-text", state.whyClosed?.id)
                assertFalse(state.canTryAgain)
                model.dismissProblem()
                assertNull(state.problem)
                assertNull(state.whyClosed)

                room.other.moveItem(room.itemId, ItemTarget(from, 0))
                room.store.refresh()
                pullOut()
                assertNull(state.problem)
                assertEquals("Too late", entry?.review)
                model.cancelEntry()
            }
            room.other.putInCrate(room.itemId, crateIds())
            room.store.refresh()
            assertEquals("client.$word.crated-elsewhere", state.whyClosed?.id)
        }
    }

    @Test
    fun anItemThatAnotherDeviceGaveAwayClosesAndSaysWhy() = runTest {
        for (isSaving in listOf(true, false)) eachCard {
            write("2015", review = "Too late")
            room.other.deleteItem(room.itemId)
            if (isSaving) model.saveEntry() else room.store.refresh()
            assertNull(state.item)
            assertEquals("client.${room.kind.name.lowercase()}.given-away-elsewhere", state.whyClosed?.id)
            assertFalse(state.canTryAgain)
        }
    }

    /** The library of the next user doesn't have the open item either, and that is no news about the item. */
    @Test
    fun theItemOfAnotherUserClosesWithoutAReason() = runTest {
        eachCard {
            room.drafts.clear()
            room.other.deleteItem(room.itemId)
            room.store.refresh()
            assertNull(state.item)
            assertNull(state.problem)
            assertNull(state.whyClosed)
        }
    }

    @Test
    fun aRefusalHasNoSecondTry() = runTest {
        eachCard {
            write("2015")
            model.saveEntry()
            room.api.reject("crossOutRead", apiError(429, ApiErrorCode.CROSSED_OUT_LIMIT))
            model.crossOut(reads().single().id)
            assertNotNull(state.problem)
            assertFalse(state.canTryAgain)
            room.api.reject("crossOutRead", noConnection)
            model.crossOut(reads().single().id)
            assertTrue(state.canTryAgain)
            model.dismissProblem()
            assertFalse(state.canTryAgain)
            model.tryAgain()
            assertEquals(1, reads().size)
        }
    }

    /** The server saved the first try, and nobody knew it. A second line would be wrong. */
    @Test
    fun aSavedActionIsNotSentAgain() = runTest {
        eachCard {
            write("2015")
            room.api.lose("addRead")
            room.api.reject("getLibrary", noConnection)
            model.saveEntry()
            assertEquals(ProblemKind.UNCONFIRMED, state.problem?.kind)
            model.tryAgain()
            assertNull(state.problem)
            assertNull(entry)
            assertEquals(1, reads().size)

            room.api.lose("crossOutRead")
            room.api.reject("getLibrary", noConnection)
            model.crossOut(reads().single().id)
            assertEquals(ProblemKind.UNCONFIRMED, state.problem?.kind)
            model.tryAgain()
            assertNull(state.problem)
            assertEquals(1, room.api.count("crossOutRead"))
            assertEquals(1, card.crossedOut.size)
        }
    }

    @Test
    fun theDraftStaysWhenTheItemGoesBack() = runTest {
        eachCard {
            write("2020", review = "Half")
            model.openNotes()
            model.typeNotes("Mine")
            model.putBack()
            assertNull(state.item)
            model.pullOut(room.itemId)
            if (season != null) (model as OpenSeriesViewModel).openSeason(season)
            assertEquals("Half" to "Mine", entry?.review to card.notesDraft?.text)
            model.cancelEntry()
            // The date of today can be old at the next time.
            model.writeEntry("25/12/2026")
            model.putBack()
            model.pullOut(room.itemId)
            if (season != null) (model as OpenSeriesViewModel).openSeason(season)
            assertNull(entry)
            room.drafts.clear()
            assertNull(card.notesDraft)
        }
    }

    @Test
    fun thePrivateNotesHaveTheirCrossedOutLines() = runTest {
        eachCard {
            model.openNotes()
            model.typeNotes(" Mine ")
            model.saveNotes()
            assertEquals("Mine", notes())
            assertEquals("Mine", card.privateNotes)
            model.crossOutNotes()
            assertNull(notes())
            assertEquals(listOf<String?>("Mine"), card.crossedOutNotes.map { it.text })
            assertEquals(emptyList(), card.crossedOut)
            room.other.setPrivateNotes(room.itemId, PrivateNotesRequest("New"), season)
            room.store.refresh()
            model.writeAgain(card.crossedOutNotes.single().id)
            assertEquals("Mine", notes())
            assertEquals(listOf<String?>("New"), card.crossedOutNotes.map { it.text })
        }
    }

    @Test
    fun wrongValuesHaveReadableProblems() = runTest {
        eachCard {
            write("someday", review = "a".repeat(LibraryLimits.REVIEW_MAX_LENGTH + 1))
            assertNull(entry?.dateProblem)
            model.finishField()
            assertEquals("client.item.wrong-date", entry?.dateProblem?.id)
            assertEquals("client.item.text-too-long" to -1, entry?.reviewProblem?.id to entry?.reviewRemaining)
            model.saveEntry()
            assertNotNull(entry)
            model.stampRating(41)
            assertEquals("client.item.rating-range", problem)
            model.typeReview("a\u0000")
            assertEquals("client.item.text-wrong-character", entry?.reviewProblem?.id)
            assertEquals(0, room.api.count("addRead"))
        }
    }

    @Test
    fun aFullCardSaysSo() = runTest {
        eachCard {
            repeat(LibraryLimits.MAX_CROSSED_OUT_LINES) { room.other.crossOutRead(room.other.addRead(room.itemId, ReadRequest("2000"), season).readId) }
            write("2020")
            model.saveEntry()
            model.crossOut(reads().single().id)
            assertEquals("client.item.card-full", problem)
            assertEquals(1, card.lines.size)
        }
    }

    @Test
    fun onTheCartOnlyTheNotesAndTheStampsWork() = runTest {
        eachCard(onCart = true) {
            val reason = "client.${room.kind.name.lowercase()}.shelf-first"
            assertEquals(reason, state.item?.shelfOnlyReason?.id)
            assertFalse(card.offersOpinion)
            for (action in listOf<() -> Unit>({ model.writeEntry() }, model::writeOpinion, { model.finishToday("2026") }, { model.setStatus(StatusRef.BuiltIn(BuiltInStatus.FINISHED)) })) {
                model.dismissProblem()
                action()
                assertEquals(reason, problem)
            }
            model.openNotes()
            model.typeNotes("Mine")
            model.saveNotes()
            assertEquals("Mine", notes())
            model.setHidden(true)
            assertTrue(room.saved().hidden)
            assertEquals(true, state.item?.isHidden)
        }
    }

    @Test
    fun eachKindHasItsStatuses() = runTest {
        eachCard {
            assertEquals(builtInStatusesOf(room.kind).map { StatusRef.BuiltIn(it) }, state.statuses.options.mapNotNull { it.status as? StatusRef.BuiltIn })
            for (status in builtInStatusesOf(room.kind).reversed()) {
                model.setStatus(StatusRef.BuiltIn(status))
                assertEquals(StatusRef.BuiltIn(status), room.saved().status)
                assertEquals(listOf<StatusRef>(StatusRef.BuiltIn(status)), state.statuses.options.filter { it.isSelected }.map { it.status })
            }
            val foreign = BuiltInStatus.entries.first { it !in builtInStatusesOf(room.kind) }
            model.setStatus(StatusRef.BuiltIn(foreign))
            assertEquals("client.item.changed", problem)
        }
    }

    @Test
    fun theUserMakesChangesAndRemovesAStatus() = runTest {
        eachCard {
            val before = state.statuses.options.size
            model.writeStatus()
            model.saveStatus()
            assertEquals("client.item.status-name-empty", state.statuses.draft?.nameProblem?.id)
            model.typeStatusName("Borrowed")
            model.chooseStatusColor("red")
            model.saveStatus()
            assertEquals("client.item.status-color", state.statuses.draft?.colorProblem?.id)
            model.chooseStatusColor("#112233")
            // The answer is lost, and the next try finds the status.
            room.api.lose("createCustomStatus")
            room.api.reject("getLibrary", noConnection)
            model.saveStatus()
            assertEquals(ProblemKind.UNCONFIRMED, state.problem?.kind)
            model.saveStatus()
            val own = state.statuses.options.single { it.isSelected }
            assertEquals("Borrowed" to before + 1, own.ownName to state.statuses.options.size)
            val id = (own.status as StatusRef.Custom).statusId
            model.editStatus(id)
            model.typeStatusName("Lent")
            model.saveStatus()
            assertEquals("Lent", state.statuses.options.last().ownName)
            model.removeStatus(id)
            assertEquals(StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED), room.saved().status)
        }
    }

    @Test
    fun tooManyStatusesHaveAReason() = runTest {
        eachCard {
            val missing = LibraryLimits.MAX_CUSTOM_STATUSES - room.other.getLibrary().customStatuses.size
            repeat(missing) { room.other.createCustomStatus(CustomStatusRequest("Own $it", "#112233")) }
            room.store.refresh()
            assertEquals("client.item.status-limit", state.statuses.limitReason?.id)
            model.writeStatus()
            assertEquals("client.item.status-limit", problem)
            assertNull(state.statuses.draft)
        }
    }

    @Test
    fun noServerTextReachesTheUser() = runTest {
        eachCard {
            for ((code, expected) in listOf(
                ApiErrorCode.SERVICE_UNAVAILABLE to "client.problem.unavailable",
                ApiErrorCode.UNAUTHENTICATED to "client.problem.signed-out",
                ApiErrorCode.TOO_MANY_REQUESTS to "client.problem.pause",
                ApiErrorCode.BAD_REQUEST to "client.item.refused",
                ApiErrorCode.ITEM_NOT_IN_LIBRARY to "client.item.changed",
            )) {
                write("2020")
                room.api.reject("addRead", apiError(400, code))
                model.saveEntry()
                assertEquals(expected, problem)
                model.cancelEntry()
            }
            model.putBack()
            model.writeEntry()
            assertEquals("client.item.not-open", problem)
            // An item of another kind doesn't open here.
            model.pullOut("item-1")
            assertNull(state.item)
        }
    }

    /** `ItemWordsTest` checks the texts of these messages. */
    @Test
    fun eachKindUsesOnlyItsMessages() = runTest {
        for (onCart in listOf(false, true)) eachCard(onCart) {
            val names = mutableSetOf<String>()
            fun look() = Regex("client\\.[a-z.-]+").findAll(model.state.value.toString()).forEach { names += it.value }
            for (action in listOf<() -> Unit>(
                {}, { write("no date") }, model::finishField, model::saveEntry, model::cancelEntry, model::writeOpinion, model::cancelEntry,
                { model.finishToday("2026") }, { model.stampRating(99) }, { model.crossOut("no") }, model::writeStatus, model::saveStatus, model::openNotes,
            )) {
                action()
                look()
            }
            val own = "client.${room.kind.name.lowercase()}."
            assertTrue(names.any { it.startsWith(own) })
            assertEquals(emptyList(), names.filterNot { it.startsWith(own) || it.startsWith("client.item.") || it.startsWith("client.problem.") })
        }
    }

    @Test
    fun aFilmHasAPlaceForEachShowingAndStamps() = runTest {
        val room = ItemRoom(this, ItemKind.FILM)
        room.add(emptyDetails(ItemKind.FILM))
        val model = room.film()
        model.pullOut(room.itemId)
        model.writeEntry()
        model.chooseVenue(Venue.CINEMA)
        model.saveEntry()
        assertEquals("client.item.venue.cinema", model.state.value.card?.lines?.single()?.facts?.venue?.id)
        assertEquals(Venue.CINEMA, room.saved().reads.single().venue)
        // The place comes back with the line.
        model.crossOut(room.saved().reads.single().id)
        assertEquals("client.item.venue.cinema", model.state.value.card?.crossedOut?.single()?.facts?.venue?.id)
        model.writeAgain(room.saved().crossedOut.single().id)
        assertEquals(Venue.CINEMA, room.saved().reads.single().venue)
        model.editEntry(room.saved().reads.single().id)
        model.chooseVenue(null)
        model.saveEntry()
        assertNull(room.saved().reads.single().venue)
        // The line without an end is about no showing.
        model.writeOpinion()
        model.chooseVenue(Venue.HOME)
        assertNull(model.state.value.card?.entry?.venue)

        model.setMedium(VideoMedium.VHS, true)
        model.setMedium(VideoMedium.DVD, true)
        model.setMedium(VideoMedium.DVD, true)
        assertEquals(listOf(VideoMedium.VHS, VideoMedium.DVD), model.state.value.parts?.media)
        model.setMedium(VideoMedium.VHS, false)
        assertEquals(listOf(VideoMedium.DVD), room.saved().media)
        assertNull(model.state.value.problem)
    }
}
