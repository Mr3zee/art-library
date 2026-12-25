package io.github.mr3zee.artlibrary.gateway.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.assertErrors
import io.github.mr3zee.artlibrary.gateway.json
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.GetSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharingSettingsResponse
import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.OnCart
import io.github.mr3zee.artlibrary.library.v1.OpenedWing
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.RemoveFriendsLetterRequest
import io.github.mr3zee.artlibrary.library.v1.RemoveFriendsLetterResponse
import io.github.mr3zee.artlibrary.library.v1.SetItemHiddenRequest
import io.github.mr3zee.artlibrary.library.v1.SetItemHiddenResponse
import io.github.mr3zee.artlibrary.library.v1.SetWingSharedRequest
import io.github.mr3zee.artlibrary.library.v1.SetWingSharedResponse
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.SharingSettings
import io.github.mr3zee.artlibrary.library.v1.SharingSwitches
import io.github.mr3zee.artlibrary.library.v1.UpdateSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateSharingSettingsResponse
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.client.HttpClient
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.put
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

class SharingRoutesTest {
    private class FakeSharing : SharingService by unused() {
        var failure: GrpcStatusCode? = null
        var failureText = "text"
        var stored = SharingSettings {
            switches = SharingSwitches { showRatings = true }
            reviewCount = 3
        }

        private fun check(accountId: String) {
            assertEquals(ACCOUNT_ID, accountId)
            failure?.let { throw it.asException(failureText) }
        }

        override suspend fun getSharingSettings(message: GetSharingSettingsRequest): GetSharingSettingsResponse {
            check(message.accountId)
            return GetSharingSettingsResponse { settings = stored }
        }

        override suspend fun updateSharingSettings(message: UpdateSharingSettingsRequest): UpdateSharingSettingsResponse {
            check(message.accountId)
            stored = SharingSettings {
                switches = message.switches
                reviewedByOwner = true
                reviewCount = 3
            }
            return UpdateSharingSettingsResponse { settings = stored }
        }

        override suspend fun setWingShared(message: SetWingSharedRequest): SetWingSharedResponse {
            check(message.accountId)
            stored = SharingSettings {
                switches = stored.switches
                reviewCount = 3
                wings = listOf(OpenedWing { wing = message.wing; shared = message.shared })
            }
            return SetWingSharedResponse { settings = stored }
        }

        override suspend fun removeFriendsLetter(message: RemoveFriendsLetterRequest): RemoveFriendsLetterResponse {
            check(message.accountId)
            val hadLetter = stored.friendsLetter
            stored = SharingSettings { switches = stored.switches; reviewCount = 3 }
            assertTrue(hadLetter)
            return RemoveFriendsLetterResponse { settings = stored }
        }

        override suspend fun setItemHidden(message: SetItemHiddenRequest): SetItemHiddenResponse {
            check(message.accountId)
            return SetItemHiddenResponse {
                change = LibraryChange {
                    wing = Wing.BOOKS
                    revision = 5
                    items = listOf(
                        Item {
                            id = message.itemId
                            kind = ItemKind.BOOK
                            place = Place { kind = Place.Kind.Cart(OnCart {}) }
                            hidden = message.hidden
                        },
                    )
                }
            }
        }
    }

    private suspend fun HttpClient.put(path: String, body: String) = put("/api/v1/library/$path") {
        signedIn()
        json(body)
    }

    private fun switches(ratings: Boolean, dates: Boolean, reviews: Boolean, wishlist: Boolean, progress: Boolean) =
        """{"showRatings":$ratings,"showDates":$dates,"showReviews":$reviews,"showWishlist":$wishlist,"showProgress":$progress}"""

    @Test
    fun readsAndReplacesTheSwitches() = testGateway(sharing = FakeSharing()) {
        suspend fun get() = client.get("/api/v1/library/sharing") { signedIn() }.bodyAsText()
        val start = """{"switches":${switches(true, false, false, false, false)},"reviewed":false,"wings":[],"reviewCount":3,"friendsLetter":false}"""
        assertEquals(start, get())
        for (position in 0..4) {
            val values = switches(position == 0, position == 1, position == 2, position == 3, position == 4)
            val response = client.put("sharing", values)
            assertEquals(HttpStatusCode.OK, response.status)
            assertEquals("""{"switches":$values,"reviewed":true,"wings":[],"reviewCount":3,"friendsLetter":false}""", response.bodyAsText())
            assertEquals(response.bodyAsText(), get())
        }
    }

    @Test
    fun opensAndClosesEachWing() = testGateway(sharing = FakeSharing()) {
        for (wing in listOf("BOOKS", "VIDEO", "GAMES")) for (shared in listOf(false, true)) {
            val response = client.put("sharing/wings/$wing", """{"shared":$shared}""")
            assertEquals(HttpStatusCode.OK, response.status)
            val text = response.bodyAsText()
            assertTrue(""""wings":[{"wing":"$wing","isShared":$shared}]""" in text, text)
        }
    }

    /** A wing that no release has, and one that the account didn't open, have the same answer. */
    @Test
    fun anUnknownWingIsAsOneThatIsNotOpened() {
        val sharing = FakeSharing()
        testGateway(sharing = sharing) {
            suspend fun answer(wing: String) = client.put("sharing/wings/$wing", """{"shared":true}""").let { it.status to it.bodyAsText() }
            val unknown = answer("MUSIC")
            assertEquals(HttpStatusCode.NotFound, unknown.first)
            sharing.failure = GrpcStatusCode.NOT_FOUND
            // The text of `library`.
            sharing.failureText = "This doesn't exist."
            assertEquals(unknown, answer("GAMES"))
        }
    }

    @Test
    fun showsTheLetterToExistingUsersOnce() {
        val sharing = FakeSharing()
        sharing.stored = SharingSettings { switches = SharingSwitches {}; reviewCount = 3; friendsLetter = true }
        testGateway(sharing = sharing) {
            suspend fun get() = client.get("/api/v1/library/sharing") { signedIn() }.bodyAsText()
            assertTrue("\"friendsLetter\":true" in get(), get())
            val response = client.delete("/api/v1/library/sharing/letter") { signedIn() }
            assertEquals(HttpStatusCode.OK, response.status)
            assertEquals(response.bodyAsText(), get())
            assertTrue("\"friendsLetter\":true" !in get(), get())
        }
    }

    @Test
    fun hidesAndShowsAnItem() = testGateway(sharing = FakeSharing()) {
        for (hidden in listOf(true, false)) {
            val response = client.put("items/i1/hidden", """{"hidden":$hidden}""")
            assertEquals(HttpStatusCode.OK, response.status)
            val text = response.bodyAsText()
            assertTrue("\"id\":\"i1\"" in text && "\"hidden\":$hidden" in text && "\"revision\":5" in text, text)
        }
    }

    @Test
    fun needsAllValues() = testGateway {
        for ((path, body) in listOf("sharing" to """{"showRatings":true}""", "sharing/wings/BOOKS" to "{}", "items/i1/hidden" to "{}")) {
            client.put(path, body).assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
            client.put("/api/v1/library/$path") { signedIn() }
                .assertError(HttpStatusCode.UnsupportedMediaType, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE)
        }
    }

    @Test
    fun reportsErrors() {
        val sharing = FakeSharing()
        testGateway(sharing = sharing) {
            val errors = mapOf(GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.NOT_FOUND))
            assertErrors(errors, { sharing.failure = it }) { client.get("/api/v1/library/sharing") { signedIn() } }
            assertErrors(errors, { sharing.failure = it }) { client.put("sharing", switches(true, true, true, true, true)) }
            // An item in the crate.
            val hiddenErrors = errors + (GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.ITEM_NOT_IN_LIBRARY))
            assertErrors(hiddenErrors, { sharing.failure = it }) { client.put("items/i1/hidden", """{"hidden":true}""") }
        }
    }
}
