package io.github.mr3zee.artlibrary.api

import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.admin.ManagedAccount
import io.github.mr3zee.artlibrary.api.admin.ManagedAccountList
import io.github.mr3zee.artlibrary.api.admin.NewPasswordLink
import io.github.mr3zee.artlibrary.api.auth.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.Friend
import io.github.mr3zee.artlibrary.api.friends.FriendBlock
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.api.friends.FriendInvite
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.api.friends.InviteState
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.Letter
import io.github.mr3zee.artlibrary.api.friends.LetterKind
import io.github.mr3zee.artlibrary.api.friends.NewLock
import io.github.mr3zee.artlibrary.api.friends.OwnInvite
import io.github.mr3zee.artlibrary.api.friends.SendFriendRequest
import io.github.mr3zee.artlibrary.api.friends.SentRequest
import io.github.mr3zee.artlibrary.api.friends.SentRequestState
import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.api.friends.VisitedCover
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedMedia
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.friends.VisitedRoom
import io.github.mr3zee.artlibrary.api.friends.VisitedSeason
import io.github.mr3zee.artlibrary.api.friends.VisitedShelf
import io.github.mr3zee.artlibrary.api.library.AddItemRequest
import io.github.mr3zee.artlibrary.api.library.ApplyResult
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.CoverCrops
import io.github.mr3zee.artlibrary.api.library.CratedBook
import io.github.mr3zee.artlibrary.api.library.CutStatus
import io.github.mr3zee.artlibrary.api.library.CutStatusRequest
import io.github.mr3zee.artlibrary.api.library.DeleteCustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.DeleteOldShelfRequest
import io.github.mr3zee.artlibrary.api.library.DeleteShelfRequest
import io.github.mr3zee.artlibrary.api.library.EmptyCrateRequest
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.OldShelf
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.PutInCrateRequest
import io.github.mr3zee.artlibrary.api.library.ReorderWingsRequest
import io.github.mr3zee.artlibrary.api.library.RestoreShelfRequest
import io.github.mr3zee.artlibrary.api.library.SetFormatRequest
import io.github.mr3zee.artlibrary.api.library.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.Wings
import io.github.mr3zee.artlibrary.api.library.with
import io.github.mr3zee.artlibrary.api.library.cropsOf
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.time.Instant
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException
import kotlinx.serialization.descriptors.elementNames
import kotlinx.serialization.json.Json

/** The JSON that other clients depend on. */
class JsonFormatTest {
    private inline fun <reified T> assertJson(json: String, value: T) {
        assertEquals(json, Json.encodeToString(value))
        assertEquals(value, Json.decodeFromString<T>(json))
    }

    @Test
    fun writesPlaceWithType() {
        assertJson(
            """{"recordId":"e","target":{"place":{"type":"SHELF","shelfId":"s"},"index":2}}""",
            AddItemRequest("e", ItemTarget(ItemPlace.OnShelf("s"), index = 2)),
        )
        assertJson("""{"place":{"type":"CART"},"index":0}""", ItemTarget(ItemPlace.Cart, index = 0))
    }

    @Test
    fun writesTheCrate() {
        val item = LibraryItem("i", ItemKind.BOOK, "e", ItemPlace.Crate, addedAt = Instant.parse("2026-12-22T10:00:00Z"))
        val json = """{"item":{"id":"i","kind":"BOOK","recordId":"e","place":{"type":"CRATE"},"addedAt":"2026-12-22T10:00:00Z"}"""
        assertJson("$json,\"from\":{\"place\":{\"type\":\"CART\"},\"index\":1}}", CratedBook(item, ItemTarget(ItemPlace.Cart, 1)))
        assertJson("$json}", CratedBook(item))
        assertJson("""{"itemId":"i","expectedCrateIds":[]}""", PutInCrateRequest("i", emptyList()))
        assertJson("""{"itemIds":["i"]}""", EmptyCrateRequest(listOf("i")))
    }

    @Test
    fun writesTheWings() {
        assertJson("""{"opened":["VIDEO","BOOKS"],"openable":["GAMES"]}""", Wings(listOf(Wing.VIDEO, Wing.BOOKS), listOf(Wing.GAMES)))
        assertJson("""{"wings":["BOOKS","VIDEO"]}""", ReorderWingsRequest(listOf(Wing.BOOKS, Wing.VIDEO)))
    }

    @Test
    fun aChangeOfAnotherWingDoesNotFit() {
        val books = Library(Wing.BOOKS, emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), revision = 3)
        assertEquals(ApplyResult.Applied(books.copy(revision = 4)), books.with(LibraryChange(Wing.BOOKS, revision = 4)))
        assertEquals(ApplyResult.ReloadNeeded, books.with(LibraryChange(Wing.VIDEO, revision = 4)))
    }

    @Test
    fun writesTheWaysBack() {
        assertJson("""{"id":"o","name":"Poetry","itemIds":["i"],"index":2}""", OldShelf("o", "Poetry", listOf("i"), 2))
        assertJson("""{"id":"c","name":"Lent","color":"#336699","itemIds":[]}""", CutStatus("c", "Lent", "#336699", emptyList()))
        assertJson("""{"moveItemsTo":"s","expectedOldShelfIds":["o"]}""", DeleteShelfRequest("s", listOf("o")))
        assertJson("""{"expectedOldShelfIds":["o"]}""", RestoreShelfRequest(null, listOf("o")))
        assertJson("""{"expectedOldShelfIds":["o"]}""", DeleteOldShelfRequest(listOf("o")))
        assertJson("""{"replacement":"FINISHED","expectedCutStatusIds":["c"]}""", DeleteCustomStatusRequest(BuiltInStatus.FINISHED, listOf("c")))
        assertJson("""{"expectedCutStatusIds":["c"]}""", CutStatusRequest(listOf("c")))
    }

    @Test
    fun writesTheCopiesWithTheirType() {
        val copy = GameCopy(GameEdition(GamePlatform.PC, GameCase.DIGITAL), GameStore.GOG)
        val game = """{"edition":{"platform":"PC","case":"DIGITAL"},"store":"GOG"}"""
        assertJson(
            """{"edition":$game,"holdings":[{"type":"VIDEO","medium":"DVD"},{"type":"GAME","copy":$game}]}""",
            Copies(copy, listOf(Holding.Video(VideoMedium.DVD), Holding.Game(copy))),
        )
    }

    @Test
    fun aTotalNeedsItsNewValue() {
        assertEquals(SetTotalMinutesRequest(null, shown = 5), Json.decodeFromString("""{"minutes":null,"shown":5}"""))
        assertFailsWith<SerializationException> { Json.decodeFromString<SetTotalMinutesRequest>("""{"shown":5}""") }
    }

    @Test
    fun writesStatusWithType() {
        assertJson<StatusRef>("""{"type":"BUILT_IN","status":"FINISHED"}""", StatusRef.BuiltIn(BuiltInStatus.FINISHED))
        assertJson<StatusRef>("""{"type":"CUSTOM","statusId":"c"}""", StatusRef.Custom("c"))
    }

    @Test
    fun acceptsAbsentValues() {
        val item = LibraryItem(
            id = "i",
            kind = ItemKind.BOOK,
            recordId = "e",
            place = ItemPlace.Cart,
            format = BookFormat.EBOOK,
            reads = listOf(Experience("r", "2015-03"), Experience("s")),
            opinion = Opinion(35),
            privateNotes = "Lent",
            addedAt = Instant.parse("2026-12-22T10:00:00Z"),
        )
        assertJson(
            """{"wing":"BOOKS","revision":7,"items":[{"id":"i","kind":"BOOK","recordId":"e",""" +
                """"place":{"type":"CART"},"format":"EBOOK","reads":[{"id":"r","date":"2015-03"},{"id":"s"}],""" +
                """"addedAt":"2026-12-22T10:00:00Z","opinion":{"ratingQuarters":35},"privateNotes":"Lent"}],""" +
                """"editions":[{"id":"e","title":"T","source":"MANUAL","sourceKey":"e"}]}""",
            LibraryChange(
                Wing.BOOKS,
                revision = 7,
                items = listOf(item),
                editions = listOf(BookEdition("e", "T", source = BookSource.MANUAL, sourceKey = "e")),
            ),
        )
    }

    @Test
    fun coverWithoutSizesHasOneAddress() {
        assertJson(
            """{"key":"k","coverUrl":"/k","width":2,"height":3,"dominantColors":["#112233"]}""",
            RecordCover("k", "/k", 2, 3, listOf("#112233"), smallUrl = "/k", mediumUrl = "/k"),
        )
        assertJson(
            """{"key":"k","coverUrl":"/k","width":2,"height":3,"dominantColors":[],"smallUrl":"/s","mediumUrl":"/m"}""",
            RecordCover("k", "/k", 2, 3, emptyList(), smallUrl = "/s", mediumUrl = "/m"),
        )
    }

    @Test
    fun requiresFormatInRequest() {
        assertJson("""{"format":null}""", SetFormatRequest(null))
        assertFailsWith<SerializationException> { Json.decodeFromString<SetFormatRequest>("{}") }
    }

    @Test
    fun writesFriends() {
        val time = Instant.parse("2026-12-23T10:00:00Z")
        assertJson(
            """{"ownAddress":"ann@a.example","otherInstancesAllowed":true,""" +
                """"friends":[{"id":"f","address":"kim@b.example","displayName":"Kim","condition":"OPEN"}],""" +
                """"sentRequests":[{"id":"s","address":"lee@b.example","sentAt":"2026-12-23T10:00:00Z",""" +
                """"expiresAt":"2026-12-23T10:00:00Z","state":"SENT"}],""" +
                """"letters":[{"id":"l","kind":"FRIEND_REQUEST","address":"bob@a.example","displayName":"Bob",""" +
                """"receivedAt":"2026-12-23T10:00:00Z","newLock":{"knownKeyId":"x","offeredKeyId":"y","changedAt":"2026-12-23T10:00:00Z"}}],""" +
                """"blocks":[{"id":"b","target":{"type":"DOMAIN","domain":"c.example"}}],""" +
                """"invites":[{"id":"i","createdAt":"2026-12-23T10:00:00Z","expiresAt":"2026-12-23T10:00:00Z","hint":"wxyz","state":"OPEN"}]}""",
            Friends(
                ownAddress = "ann@a.example",
                otherInstancesAllowed = true,
                friends = listOf(Friend("f", "kim@b.example", "Kim", FriendCondition.OPEN)),
                sentRequests = listOf(SentRequest("s", "lee@b.example", time, time, state = SentRequestState.SENT)),
                letters = listOf(Letter("l", LetterKind.FRIEND_REQUEST, "bob@a.example", "Bob", time, NewLock("x", "y", time))),
                blocks = listOf(FriendBlock("b", BlockTarget.Domain("c.example"))),
                invites = listOf(OwnInvite("i", time, time, "wxyz", InviteState.OPEN)),
            ),
        )
    }

    /**
     * A new field or state here can show the reason why a request has no success (P-046). The key in a link isn't such a reason (P-058). `endedAt` is
     * only the time of `INVITE_NOT_VALID`: the own instance never sent such a request.
     */
    @Test
    fun sentRequestHasOnlyTheKnownFields() {
        val names = SentRequest.serializer().descriptor.elementNames.toSet()
        assertEquals(setOf("id", "address", "sentAt", "expiresAt", "newLock", "state", "endedAt"), names)
        assertEquals(listOf("UNKNOWN", "SENT", "INVITE_NOT_VALID"), SentRequestState.entries.map { it.name })
    }

    /** Only the answer that makes a link has its secret. */
    @Test
    fun ownInviteHasOnlyTheKnownFields() {
        val names = OwnInvite.serializer().descriptor.elementNames.toSet()
        assertEquals(setOf("id", "createdAt", "expiresAt", "hint", "state"), names)
    }

    /** An administrator never sees the books or the friends of an account, and no number of them (P-079). Don't add one here. */
    @Test
    fun managedAccountHasOnlyTheKnownFields() {
        fun names(serializer: KSerializer<*>) = serializer.descriptor.elementNames.toSet()
        assertEquals(setOf("accounts", "listedAt", "unfinishedDeletions"), names(ManagedAccountList.serializer()))
        assertEquals(
            setOf("id", "userName", "displayName", "role", "state", "createdAt", "passwordLinkExpiresAt", "isNew"),
            names(ManagedAccount.serializer()),
        )
    }

    @Test
    fun thePartsOfAnOldPictureAreNotForTheNewOne() {
        val crops = CoverCrops("old", poster = CoverCrop(0, 0, 5_000))
        val item = LibraryItem("i", ItemKind.FILM, "f", ItemPlace.Cart, addedAt = Instant.DISTANT_PAST, coverCrops = crops)
        fun picture(key: String) = RecordCover(key, "/$key", 400, 600, listOf("#112233"))
        assertEquals(listOf(crops, null, null), listOf(picture("old"), picture("new"), null).map(item::cropsOf))
    }

    /** A new field here can show hidden data. "Hidden data" in `docs/federation.md` has the rules. */
    @Test
    fun visitHasOnlyTheKnownFields() {
        fun names(serializer: KSerializer<*>) = serializer.descriptor.elementNames.toSet()
        assertEquals(setOf("ownerDisplayName", "wing", "wings", "shelves", "cart", "items", "customStatuses"), names(VisitedLibrary.serializer()))
        // `unknownItems` has only places of items that the other instance sent after its filter. So it can't show a hidden item.
        assertEquals(setOf("version", "room", "firstItem", "continuedReads", "items", "unknownItems", "nextPage"), names(VisitPage.serializer()))
        assertEquals(setOf("ownerDisplayName", "wings", "shelves", "cartItemCount", "itemCount", "customStatuses"), names(VisitedRoom.serializer()))
        assertEquals(setOf("id", "name", "itemCount"), names(VisitedShelf.serializer()))
        // `pose` is never the ID of a stack, because the ID can show a hidden item.
        assertEquals(
            setOf(
                "id", "record", "status", "format", "reads", "opinion", "pose", "standingCrop", "lyingCrop", "posterCrop", "frontCrop", "copies", "seasons",
                "ownTotalMinutes", "tray",
            ),
            names(VisitedItem.serializer()),
        )
        assertEquals(setOf("date", "ratingQuarters", "review", "season", "venue", "extent", "minutes"), names(VisitedRead.serializer()))
        assertEquals(setOf("ratingQuarters", "review"), names(VisitedOpinion.serializer()))
        assertEquals(setOf("season", "episodes", "opinion"), names(VisitedSeason.serializer()))
        // Nothing tells that a user typed the record, and never which user.
        assertEquals(setOf("title", "year", "cover", "details"), names(VisitedMedia.serializer()))
        assertEquals(
            setOf("width", "height", "dominantColors", "smallUrl", "mediumUrl", "largeUrl"),
            names(VisitedCover.serializer()),
        )
    }

    @Test
    fun readsUnknownValuesOfNewerServer() {
        val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }
        assertEquals(ApiErrorCode.UNKNOWN, json.decodeFromString<ApiError>("""{"code":"LATER","message":""}""").code)
        val friend = """{"id":"f","address":"kim","displayName":"Kim","condition":"LATER"}"""
        assertEquals(FriendCondition.UNKNOWN, json.decodeFromString<Friend>(friend).condition)
        val account = """{"id":"a","userName":"ann","displayName":"Ann","createdAt":"2026-12-23T10:00:00Z","state":"LATER"}"""
        assertEquals(AccountState.UNKNOWN, json.decodeFromString<ManagedAccount>(account).state)
        val letter = """{"id":"l","kind":"LATER","address":"kim","displayName":"Kim","receivedAt":"2026-12-23T10:00:00Z"}"""
        assertEquals(LetterKind.UNKNOWN, json.decodeFromString<Letter>(letter).kind)
        val times = """"sentAt":"2026-12-23T10:00:00Z","createdAt":"2026-12-23T10:00:00Z","expiresAt":"2026-12-23T10:00:00Z""""
        for (state in listOf("", ""","state":"LATER"""")) {
            assertEquals(SentRequestState.UNKNOWN, json.decodeFromString<SentRequest>("""{"id":"s","address":"kim",$times$state}""").state)
            assertEquals(InviteState.UNKNOWN, json.decodeFromString<OwnInvite>("""{"id":"i",$times$state}""").state)
        }
    }

    @Test
    fun hidesSecretsInText() {
        assertFalse("secret" in SendFriendRequest("kim", InviteTicket("secret")).toString())
        assertFalse("secret" in FriendInvite("i", "secret", Instant.parse("2026-12-23T10:00:00Z")).toString())
        assertFalse("secret" in NewPasswordLink("secret", Instant.parse("2026-12-23T10:00:00Z")).toString())
        assertFalse("secret" in UsePasswordLinkRequest("secret", "secret").toString())
    }
}
