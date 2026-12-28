package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.auth.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.api.friends.InviteState
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.LetterKind
import io.github.mr3zee.artlibrary.api.friends.SentRequestState
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedPose
import io.github.mr3zee.artlibrary.api.friends.VisitedSeason
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemPose
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SetEpisodesRequest
import io.github.mr3zee.artlibrary.api.library.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.catalog.encode
import io.github.mr3zee.artlibrary.catalog.stripes
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.friends.CopyResult
import io.github.mr3zee.artlibrary.client.friends.WishlistCopy
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.suite.assertError
import io.github.mr3zee.artlibrary.common.TelemetryRecorder
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.InviteLink
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.valueOrNull
import io.github.mr3zee.artlibrary.federation.TestInternet
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import io.opentelemetry.api.OpenTelemetry
import java.awt.Color
import java.io.ByteArrayOutputStream
import java.nio.file.Files
import javax.imageio.ImageIO
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.measureTimedValue
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

/** Two complete instances with the browser API of the visitor, TLS between them, and real databases. */
class TwoInstancesTest {
    private val internet = TestInternet(listOf("a.example", "b.example"))

    private inner class Instance(domain: String, telemetry: OpenTelemetry = OpenTelemetry.noop()) : AutoCloseable {
        private val site = internet.Site(domain, { stack.port }, { stack.externalPort })
        val stack: RealStack = RealStack(
            configureFederation = { config ->
                config.copy(
                    domain = domain, firstMode = FederationMode.OPEN, publicEndpoint = site.endpoint, externalPort = 0,
                    keyFile = Files.createTempDirectory("federation-key").resolve("instance.key"),
                )
            },
            startsFederation = { internet.startFederation(it, telemetry) },
            telemetry = telemetry,
        )

        override fun close() {
            stack.close()
            site.close()
        }
    }

    private suspend fun GatewayClient.waitFor(isDone: (Friends) -> Boolean) =
        withTimeout(40.seconds) { while (!isDone(friends.getFriends())) delay(100.milliseconds) }

    /** Kim is on another instance than Ann, and they are friends. [isReviewed]: Kim confirmed "What friends see". */
    private fun test(
        telemetry: OpenTelemetry = OpenTelemetry.noop(),
        isReviewed: Boolean = true,
        block: suspend (own: RealStack, other: RealStack, ann: GatewayClient, kim: GatewayClient) -> Unit,
    ) = Instance("a.example", telemetry).use { a ->
        Instance("b.example", telemetry).use { b ->
            runBlocking {
                val ann = a.stack.client().also { it.register("ann") }
                val kim = b.stack.client().also { it.register("kim") }
                if (isReviewed) kim.confirmWhatFriendsSee()
                val link = assertNotNull(InviteLink.parse(kim.friends.createInvite().link, ownDomain = "a.example").valueOrNull())
                ann.friends.sendRequest(link.address.toString(), InviteTicket(link.code, link.keyId))
                for (client in listOf(ann, kim)) client.waitFor { it.friends.singleOrNull()?.condition == FriendCondition.OPEN }
                block(a.stack, b.stack, ann, kim)
            }
        }
    }

    @Test
    fun visitsAFriendOnAnotherInstance() = test { own, _, ann, kim -> visit(own, ann, kim) }

    /** Both instances write their telemetry into one recorder. */
    @Test
    fun privateNotesCrossedOutLinesAndTheCrateNeverLeaveTheInstance() = TelemetryRecorder("all-in-one").use { recorder ->
        test(recorder.telemetry) { own, other, ann, kim ->
            val library = PrivateLibrary(kim).also { it.fill() }
            val friend = ann.friends.getFriends().friends.single().id
            RawBrowser(own).use { browser ->
                browser.signIn("ann")
                val before = browser.friendAnswers(friend, library)
                val next = assertNotNull(nextPage(browser.visitPage(friend, null)))
                library.setNotes(PRIVATE_MARKER)
                val second = browser.visitPage(friend, next)
                assertEquals(200, second.statusCode(), second.text)
                val after = browser.friendAnswers(friend, library)
                assertEquals(before.size, after.size)
                for ((index, answer) in before.withIndex()) assertEquals(answer, after[index], "$index")
                assertFalse(after.any { PRIVATE_MARKER in "$it" })
            }
            ann.copyText(friend, "Shown")
            assertNull(ann.library.getLibrary().items.single().privateNotes)
            assertFalse(own.storedData().values.flatten().any { PRIVATE_MARKER in it })
            assertEquals(library.items.size, other.storedData().values.flatten().count { PRIVATE_MARKER in it })

            RawBrowser(own).use { browser ->
                browser.signIn("ann")
                browser.checkCrossedOutLines(kim, friend, library)
                browser.checkWaysBack(kim, friend, library)
                browser.checkDelivery(kim, friend, library)
                browser.checkCrate(kim, friend, library)
            }
            assertFalse(own.storedData().values.flatten().any { LINE_MARKER in it })
            assertFalse(own.storedData().values.flatten().any { CRATE_MARKER in it || KEPT_MARKER in it || DELIVERY_MARKER in it })
        }
        assertEquals("", recorder.leaks(mapOf("private notes" to PRIVATE_MARKER, "crossed-out line" to LINE_MARKER, "review" to CRATE_MARKER, "names of removed shelves and statuses" to KEPT_MARKER, "line of a delivery" to DELIVERY_MARKER)).joinToString("\n"))
        assertContains(recorder.exported("traces"), "SetPrivateNotes")
        assertContains(recorder.exported("traces"), "ReadSharedLibrary")
    }

    /** The size of a library never stops a visit. One process has all services of both instances here. */
    @Test
    fun visitsALargeLibrary() = test { _, other, ann, kim ->
        val template = kim.books.createManual(ManualBookRequest("Template", authors = listOf("Author")))
        val shelf = kim.library.getLibrary().shelves.single().id
        val first = kim.library.addItem(template.id, ItemTarget(ItemPlace.OnShelf(shelf), 0)).itemId
        // The same IDs in both databases.
        fun id(kind: Int) = "('$kind'||lpad(n::text, 7, '0')||'-0000-4000-8000-000000000000')::uuid"
        other.changeCatalog(
            """
            INSERT INTO edition (id, work_id, source, source_key, created_by_account_id, title, authors)
            SELECT ${id(1)}, work_id, source, ${id(1)}::text, created_by_account_id, 'Book '||n, authors
            FROM edition, generate_series(1, 49999) n WHERE id = '${template.id}'
            """,
        )
        other.changeLibrary(
            """
            INSERT INTO item (id, account_id, wing, kind, record_id, shelf_id, position, built_in_status, added_at)
            SELECT ${id(2)}, account_id, wing, kind, ${id(1)}, shelf_id, n, 'FINISHED', now() FROM item, generate_series(1, 49999) n WHERE id = '$first';
            INSERT INTO experience (id, item_id, kind, date, rating_quarters, review)
            SELECT ${id(3)}, ${id(2)}, 'BOOK', '2020-03', 32, 'Review '||n FROM generate_series(1, 49999) n
            """,
        )
        val friend = ann.friends.getFriends().friends.single().id
        var pages = 0
        val (visit, time) = measureTimedValue { ann.visits.visit(friend) { pages++ } }
        println("A visit of 50,000 books on another instance: $time, $pages pages, a heap of ${Runtime.getRuntime().maxMemory() / 1_048_576} MiB")
        val library = assertNotNull(visit.library)
        assertEquals(listOf("Template") + List(49_999) { "Book ${it + 1}" }, library.items.map { it.record.title })
        assertEquals(library.items.map { it.id }, library.shelves.single().itemIds)
        assertEquals("Review 49999", library.items.last().reads.single().review)
        assertNull(ann.visits.visit(friend, visit.version).library)
    }

    /** A closed room is empty for a friend on another instance, and a change in it leaves no trace. A stack closes the gap of a hidden book. */
    @Test
    fun aClosedRoomAndAHiddenBookOfAStack() = test { _, _, ann, kim ->
        val shelf = ItemPlace.OnShelf(kim.library.getLibrary().shelves.first().id)
        suspend fun add(title: String, index: Int, pose: ItemPose) =
            kim.library.addItem(kim.books.createManual(ManualBookRequest(title)).id, ItemTarget(shelf, index, pose)).itemId
        val bottom = add("Bottom", 0, ItemPose.NewStack)
        val middle = add("Middle", 1, ItemPose.StackOf(bottom))
        add("Top", 2, ItemPose.StackOf(middle))
        val friend = ann.friends.getFriends().friends.single().id
        suspend fun poses() = ann.visits.visit(friend).library?.items?.map { it.record.title to it.pose }
        val (lying, above) = VisitedPose.LYING to VisitedPose.ON_ITEM_BEFORE
        assertEquals(listOf("Bottom" to lying, "Middle" to above, "Top" to above), poses())
        kim.sharing.setHidden(bottom, true)
        assertEquals(listOf("Middle" to lying, "Top" to above), poses())

        val open = ann.visits.visit(friend)
        kim.sharing.setWingShared(Wing.BOOKS, false)
        val closed = ann.visits.visit(friend, open.version)
        val room = assertNotNull(closed.library)
        assertEquals("" to emptyList<Any>(), room.shelves.joinToString() to room.items + room.customStatuses)
        assertNull(room.cart)
        kim.library.setPrivateNotes(middle, PrivateNotesRequest("Notes"))
        kim.library.createShelf("Secret", 0)
        assertNull(ann.visits.visit(friend, closed.version).library)
        kim.library.deleteShelf(kim.library.getLibrary().shelves.first().id)
        kim.sharing.setWingShared(Wing.BOOKS, true)
        assertEquals(open, ann.visits.visit(friend))
    }

    /** The rooms of films and games with the real services on both sides: records, facts, covers, the switches of a room, and nothing that belongs only to Kim. */
    @Test
    fun visitsTheFilmsAndTheGames() = test { own, other, ann, kim ->
        val image = kim.books.uploadCover(stripes(40, Color.RED to 30, Color.BLUE to 20).encode("png"), "image/png")
        for (wing in listOf(Wing.VIDEO, Wing.GAMES)) kim.wings.openWing(wing)
        suspend fun add(wing: Wing, title: String, details: RecordDetails, edition: GameCopy? = null): String {
            val record = kim.records.createManual(ManualRecordRequest(title, "Canary original", "xx", 1984, image.key, details))
            val shelf = ItemPlace.OnShelf(kim.library(wing).getLibrary().shelves.first().id)
            return kim.library(wing).addItem(record.id, ItemTarget(shelf, 99), edition).itemId
        }
        val copy = GameCopy(GameEdition(GamePlatform.PC, GameCase.BIG_BOX))
        val film = add(Wing.VIDEO, "Film", RecordDetails.Film(listOf("Director"), 116))
        val series = add(Wing.VIDEO, "Series", RecordDetails.Series(listOf("Creator"), listOf(Season(1, "First", 8, 1984))))
        val game = add(Wing.GAMES, "Game", RecordDetails.Game(listOf("Studio"), listOf("Canary publisher"), listOf(copy.edition)), copy)
        kim.library(Wing.VIDEO).setEpisodesSeen(series, 1, SetEpisodesRequest(3, shown = 0))
        kim.library(Wing.GAMES).setTotalMinutes(game, SetTotalMinutesRequest(90))

        val friend = ann.friends.getFriends().friends.single().id
        suspend fun room(wing: Wing) = assertNotNull(ann.visits.visit(friend, wing = wing).library)
        val wings = listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES)
        val videos = room(Wing.VIDEO)
        val games = room(Wing.GAMES)
        assertEquals(List(3) { wings }, listOf(room(Wing.BOOKS), videos, games).map { it.wings })
        assertEquals(emptyList(), room(Wing.BOOKS).items)
        assertEquals(listOf(film to ItemKind.FILM, series to ItemKind.SERIES, game to ItemKind.GAME), (videos.items + games.items).map { it.id to it.kind })
        assertEquals(listOf("Film", "Series", "Game"), (videos.items + games.items).map { it.record.title })
        assertEquals(listOf(VisitedSeason(1, 3)), videos.items.last().seasons)
        assertEquals(copy to 90, games.items.single().let { it.copies.edition to it.ownTotalMinutes })

        RawBrowser(own).use { browser ->
            browser.signIn("ann")
            val account = kim.auth.me().id
            for (wing in wings) {
                val text = browser.get("/api/v1/friends/$friend/library?wing=$wing").text
                for (hidden in listOf(account, image.key, "Canary", "manual", "/covers/")) assertFalse(hidden in text, "$wing: $hidden")
            }
            for (item in videos.items + games.items) assertEquals(200, browser.get(assertNotNull(item.record.cover).largeUrl).statusCode())
            // The same answer for a closed room, one that the owner doesn't have, and an unknown name.
            kim.sharing.setWingShared(Wing.VIDEO, false)
            val closed = room(Wing.VIDEO)
            assertFalse(closed.isThere)
            assertEquals(emptyList<Any>() to listOf(Wing.BOOKS, Wing.GAMES), closed.items + closed.shelves to closed.wings)
            val unknown = browser.get("/api/v1/friends/$friend/library?wing=MUSIC").text
            assertEquals(browser.get("/api/v1/friends/$friend/library?wing=VIDEO").text, unknown)
            assertEquals(404, browser.get(assertNotNull(videos.items.first().record.cover).largeUrl).statusCode())
        }
        assertEquals(emptySet(), own.storedCovers())
        assertFalse(own.storedData().values.flatten().any { row -> listOf(film, series, game, "Director").any { it in row } })
        assertTrue(other.storedCovers().isNotEmpty())
    }

    /** A friendship can start before Kim confirms "What friends see", but Ann then gets the answer of a closed room (P-163). */
    @Test
    fun aFriendSeesNoRoomBeforeTheOwnerConfirmsTheCard() = test(isReviewed = false) { _, _, ann, kim ->
        val shelf = ItemPlace.OnShelf(kim.library.getLibrary().shelves.first().id)
        val book = kim.library.addItem(kim.books.createManual(ManualBookRequest("Secret")).id, ItemTarget(shelf, 0)).itemId
        val friend = ann.friends.getFriends().friends.single().id
        val unreviewed = ann.visits.visit(friend)
        assertEquals(0, assertNotNull(unreviewed.library).run { items.size + shelves.size })
        assertError(404, ApiErrorCode.NOT_FOUND) { ann.visits.copyCover(friend, book) }

        kim.confirmWhatFriendsSee()
        // Ann has the version of the closed room. The confirmation makes it old.
        assertEquals(listOf("Secret"), ann.visits.visit(friend, unreviewed.version).library?.items?.map { it.record.title })
        kim.sharing.setWingShared(Wing.BOOKS, false)
        assertEquals(unreviewed, ann.visits.visit(friend))
    }

    private suspend fun visit(own: RealStack, ann: GatewayClient, kim: GatewayClient) {
        val image = kim.books.uploadCover(stripes(40, Color.RED to 30, Color.BLUE to 20).encode("png"), "image/png")
        val shelf = kim.library.getLibrary().shelves.first().id
        val (shown, secret) = listOf("Shown", "Secret").map { title ->
            kim.library.addItem(kim.books.createManual(ManualBookRequest(title, coverKey = image.key)).id, ItemTarget(ItemPlace.OnShelf(shelf), 99)).itemId
        }
        kim.library.addRead(shown, ReadRequest("2024", 35, "One\nTwo"))
        kim.library.setOpinion(shown, OpinionRequest(17, "Three\nFour"))
        val friend = ann.friends.getFriends().friends.single()
        assertEquals("kim@b.example", friend.address)
        val before = own.storedData().filterKeys { it != "library.session" }

        val both = ann.visits.visit(friend.id)
        assertEquals(listOf("Shown", "Secret"), both.library?.items?.map { it.record.title })
        kim.sharing.setHidden(secret, true)
        val room = ann.visits.visit(friend.id, both.version)
        val item = assertNotNull(room.library).items.single()
        assertEquals("One\nTwo" to 35, item.reads.single().let { it.review to it.ratingQuarters })
        assertEquals(VisitedOpinion(17, "Three\nFour"), item.opinion)
        assertNull(ann.visits.visit(friend.id, room.version).library)

        RawBrowser(own).use { browser ->
            browser.signIn("ann")
            val cover = assertNotNull(item.record.cover)
            val answer = browser.get(cover.largeUrl)
            assertEquals(200, answer.statusCode())
            assertEquals("image/jpeg" to "private, max-age=900", answer.header("Content-Type") to answer.header("Cache-Control"))
            assertEquals(cover.width to cover.height, ImageIO.read(answer.body().inputStream()).let { it.width to it.height })
            // P-046: a hidden item, an unknown one, and an unknown friend have one answer.
            val answers = listOf(shown to secret, shown to "unknown", friend.id to "unknown")
                .map { (old, new) -> browser.get(cover.largeUrl.replace(old, new)) }
                .map { listOf(it.statusCode(), it.text, it.headers().map().mapKeys { (name) -> name.lowercase() } - "date") }
            assertEquals(404, answers.first().first())
            assertEquals(1, answers.toSet().size, "$answers")
            val text = browser.get("/api/v1/friends/${friend.id}/library?wing=BOOKS").text
            for (hidden in listOf(secret, "Secret", image.key, "/covers/")) assertFalse(hidden in text, hidden)
        }
        assertEquals(before, own.storedData().filterKeys { it != "library.session" })
        assertEquals(emptySet(), own.storedCovers())

        kim.sharing.setSwitches(SharingSwitches.DEFAULT.copy(showReviews = false))
        val withoutReviews = assertNotNull(ann.visits.visit(friend.id).library).items.single()
        assertNull(withoutReviews.reads.single().review)
        assertEquals(VisitedOpinion(17), withoutReviews.opinion)
        val copied = assertIs<CopyResult.Added>(WishlistCopy(ann.books, ann.library, ann.visits).copy(friend.id, item, ann.library.getLibrary()))
        assertFalse(copied.isCoverMissing)
        assertNull(copied.response.change.items.single().opinion)
        val edition = copied.response.change.editions.single()
        assertEquals("Shown" to BookSource.MANUAL, edition.title to edition.source)
        val ownCover = assertNotNull(edition.cover)
        assertEquals(item.record.cover?.let { it.width to it.height }, ownCover.width to ownCover.height)
        assertTrue(own.storedCovers().isNotEmpty())

        kim.friends.removeFriend(kim.friends.getFriends().friends.single().id)
        assertError(404, ApiErrorCode.NOT_FRIENDS) { ann.visits.visit(friend.id, room.version) }
        assertError(404, ApiErrorCode.NOT_FOUND) { ann.visits.copyCover(friend.id, item.id) }
        // The copy belongs to Ann.
        RawBrowser(own).use { browser ->
            browser.signIn("ann")
            assertEquals(200, browser.get(ownCover.coverUrl).statusCode())
        }

        // P-196: the export has it too, also after the end of the friendship. It says nothing about Kim.
        val files = ByteArrayOutputStream().also { file -> ann.export.export(ExportRequest(privateNotes = true)) { file.write(it) } }.toByteArray().unzip()
        assertEquals(listOf("covers/${ownCover.key}.jpg"), files.keys.filter { it.startsWith("covers/") })
        val texts = files.keys + files.filterKeys { !it.startsWith("covers/") }.values.map { it.decodeToString() }
        for (ofKim in listOf("kim", "b.example", friend.id, item.id, shown, image.key)) assertTrue(texts.none { ofKim in it.lowercase() }, ofKim)
    }

    /** P-079. The other instance learns only a pause and an end. */
    @Test
    fun aFriendOfAnAccountThatIsOffOrDeleted() = Instance("a.example").use { a ->
        Instance("b.example").use { b ->
            runBlocking {
                val ann = a.stack.client().also { it.register("ann") }
                val administrator = b.stack.client().also { it.register("root") }
                val kim = b.stack.client().also { it.register("kim") }
                val link = assertNotNull(InviteLink.parse(kim.friends.createInvite().link, ownDomain = "a.example").valueOrNull())
                ann.friends.sendRequest(link.address.toString(), InviteTicket(link.code, link.keyId))
                for (client in listOf(ann, kim)) client.waitFor { it.friends.singleOrNull()?.condition == FriendCondition.OPEN }
                val friend = ann.friends.getFriends().friends.single().id
                val id = administrator.accounts.getAccounts().accounts.single { it.userName == "kim" }.id

                administrator.accounts.setState(id, AccountState.OFF)
                assertError(409, ApiErrorCode.FRIEND_PAUSED) { ann.visits.visit(friend) }
                assertEquals(FriendCondition.PAUSED, ann.friends.getFriends().friends.single().condition)
                administrator.accounts.setState(id, AccountState.ACTIVE)
                assertNotNull(ann.visits.visit(friend).library)
                assertEquals(FriendCondition.OPEN, ann.friends.getFriends().friends.single().condition)

                administrator.accounts.setState(id, AccountState.OFF)
                administrator.accounts.delete(id)
                ann.waitFor { it.friends.isEmpty() }
                assertEquals(emptyList(), ann.friends.getFriends().letters)
                assertError(404, ApiErrorCode.NOT_FRIENDS) { ann.visits.visit(friend) }
                waitUntil { administrator.accounts.getAccounts().unfinishedDeletions == 0 }
                waitUntil { b.stack.storedData().values.none { rows -> rows.any { "kim" in it } } }
            }
        }
    }

    /**
     * P-263. Only `federation` can call another instance, so the test looks at each way to it: no service calls it when Kim opens a letter, also not with
     * a call whose failure nobody reports, and no table gets work for later. The sender sees no change after it. `FederationContractTest` has the rule for
     * the contract.
     */
    @Test
    fun anOpenedLetterSendsNothingToAnotherInstance() = test { own, other, ann, kim ->
        val lee = own.client().also { it.register("lee") }
        lee.friends.sendRequest("kim@b.example")
        // Kim has a letter about the used invite too.
        kim.waitFor { friends -> friends.letters.any { it.kind == LetterKind.FRIEND_REQUEST } }
        lee.waitFor { it.sentRequests.singleOrNull()?.state == SentRequestState.SENT }
        val letter = kim.friends.getFriends().letters.single { it.kind == LetterKind.FRIEND_REQUEST }.id
        val answers = listOf(lee, ann).map { it.friends.getFriends() }

        other.countCallsToFederation { calls ->
            fun tables(stack: RealStack) = stack.storedData() - setOf("library.opened_letter", "library.session")
            val before = tables(other)
            val seen = tables(own)
            val counted = calls()
            assertEquals(listOf(letter), kim.auth.changeOpenedLetters(ChangeOpenedLettersRequest(opened = listOf(letter))).ids)
            assertEquals(listOf(letter), kim.auth.openedLetters().ids)
            assertEquals(counted, calls(), "Something called federation.")
            assertEquals(before, tables(other))
            assertEquals(seen, tables(own))
            // The counter works: this call needs federation.
            assertUnavailable { kim.friends.getFriends() }
            assertTrue(calls() > counted)
        }

        other.startFederation()
        RawBrowser(other).use { browser ->
            browser.signIn("kim")
            waitUntil { browser.get("/api/v1/friends").statusCode() == 200 }
        }
        assertTrue(kim.friends.getFriends().letters.any { it.id == letter })
        assertEquals(answers, listOf(lee, ann).map { it.friends.getFriends() })
    }

    /** P-057 and P-058. */
    @Test
    fun wrongAndRevokedLinks() = test { _, other, ann, kim ->
        val lee = other.client().also { it.register("lee") }
        val made = lee.friends.createInvite()
        val link = assertNotNull(InviteLink.parse(made.link, ownDomain = "a.example").valueOrNull())
        assertEquals(link.code.takeLast(4) to InviteState.OPEN, lee.friends.getFriends().invites.single().let { it.hint to it.state })
        assertEquals(InviteState.USED, kim.friends.getFriends().invites.single().state)
        assertEquals(emptyList(), lee.friends.revokeInvite(made.id).invites)
        ann.friends.sendRequest("lee@b.example", InviteTicket(link.code, link.keyId))
        lee.waitFor { it.letters.singleOrNull()?.kind == LetterKind.FRIEND_REQUEST }
        assertEquals(SentRequestState.SENT, ann.friends.getFriends().sentRequests.single().state)
    }
}
