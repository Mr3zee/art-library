package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.admin.ManagedAccount
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.catalog.encode
import io.github.mr3zee.artlibrary.catalog.stripes
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.suite.TestClock
import io.github.mr3zee.artlibrary.client.suite.assertError
import io.github.mr3zee.artlibrary.common.TelemetryRecorder
import io.github.mr3zee.artlibrary.domain.PasswordLink
import io.github.mr3zee.artlibrary.domain.valueOrNull
import java.awt.Color
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.hours
import kotlinx.coroutines.runBlocking

/** The actions of an administrator on the accounts (P-079), with all services. */
class AccountAdministrationTest {
    /** What the administrator `ann` must not see, and what must be gone after the deletion of `canarybob`. */
    private val canaries = listOf("Canarytitle", "Canaryauthor", "Canaryreview", "Canaryshelf", "Canarystatus", "canaryfriend", "Canaryimport", "Canarynote")

    private suspend fun GatewayClient.account(name: String): ManagedAccount = accounts.getAccounts().accounts.single { it.userName == name }

    /** Fills each kind of data of an account in all services. `cat` is a friend of `canarybob`. */
    private suspend fun RealStack.addBob(): Pair<GatewayClient, GatewayClient> {
        val bob = client().also { it.register("canarybob") }
        val cat = client().also { it.register("cat") }
        val shelf = bob.library.createShelf("Canaryshelf", 0).shelfId
        bob.library.createCustomStatus(CustomStatusRequest("Canarystatus", "#102030"))
        val cover = bob.books.uploadCover(stripes(40, Color.GREEN to 30).encode("png"), "image/png")
        val book = bob.books.createManual(ManualBookRequest("Canarytitle", authors = listOf("Canaryauthor"), coverKey = cover.key))
        val item = bob.library.addItem(book.id, ItemTarget(ItemPlace.OnShelf(shelf), 0)).itemId
        bob.library.addRead(item, ReadRequest("2020", 32, "Canaryreview"))
        // An upload without a book.
        bob.books.uploadCover(stripes(40, Color.RED to 30).encode("png"), "image/png")
        bob.books.startBatch(listOf(MATILDA_ISBN))
        ImportClient(this, client().also { it.auth.login(LoginRequest("ann", PASSWORD)) }.account("canarybob").id).use { imports ->
            imports.import(ImportClient.row("1", "Canaryimport", review = "Canaryreview", notes = "Canarynote"))
        }
        bob.friends.sendRequest("canaryfriend")
        bob.friends.createInvite()
        cat.friends.sendRequest("canarybob")
        bob.friends.acceptLetter(bob.friends.getFriends().letters.single().id)
        return bob to cat
    }

    /** The names of the tables that have [text]. */
    private fun RealStack.tablesWith(text: String): Set<String> = storedData().filterValues { rows -> rows.any { text in it } }.keys

    private suspend fun RealStack.assertBobIsGone(bobId: String) {
        // New clients, because the gateway has another port after a restart.
        val (ann, cat) = listOf("ann", "cat").map { name -> client().also { it.auth.login(LoginRequest(name, PASSWORD)) } }
        waitUntil { ann.accounts.getAccounts().unfinishedDeletions == 0 }
        for (text in canaries + "canarybob") assertEquals(emptySet(), tablesWith(text), text)
        // They stop a call that started before the deletion, and they stay for 1 day.
        assertEquals(setOf("catalog.deleted_account", "federation.deleted_account", "sync.deleted_account"), tablesWith(bobId))
        assertEquals(emptySet(), storedCovers())
        assertEquals(emptyList(), cat.friends.getFriends().friends)
        assertEquals(setOf("ann", "cat"), ann.accounts.getAccounts().accounts.map { it.userName }.toSet())
        assertError(409, ApiErrorCode.USER_NAME_TAKEN) { client().register("canarybob") }
    }

    private fun deletion(block: suspend RealStack.(ann: GatewayClient, bobId: String) -> Unit) = stackTest { ann ->
        addBob()
        val bobId = ann.account("canarybob").id
        assertTrue(storedCovers().isNotEmpty())
        for (canary in canaries) assertTrue(tablesWith(canary).isNotEmpty(), canary)
        ann.accounts.setState(bobId, AccountState.OFF)
        block(ann, bobId)
        assertBobIsGone(bobId)
    }

    @Test
    fun deletionRemovesTheDataOfAllServices() = deletion { ann, bobId -> ann.accounts.delete(bobId) }

    @Test
    fun deletionCompletesAfterACrashBeforeTheFirstService() = deletion { ann, bobId ->
        stopFederation()
        assertEquals(1, ann.accounts.delete(bobId).unfinishedDeletions)
        assertTrue(tablesWith("canarybob").any { it.startsWith("federation.") })
        stop()
        start()
    }

    @Test
    fun deletionCompletesAfterACrashBeforeTheCatalog() = deletion { ann, bobId ->
        stopCatalog()
        assertEquals(1, ann.accounts.delete(bobId).unfinishedDeletions)
        waitUntil { tablesWith("canarybob") == setOf("library.account_deletion") }
        assertTrue("catalog.edition" in tablesWith("Canarytitle"))
        assertEquals(1, ann.accounts.getAccounts().unfinishedDeletions)
        stop()
        start()
    }

    @Test
    fun deletionCompletesAfterACrashBeforeTheImports() = deletion { ann, bobId ->
        stopSync()
        assertEquals(1, ann.accounts.delete(bobId).unfinishedDeletions)
        waitUntil { tablesWith("Canarytitle").isEmpty() }
        assertTrue("sync.entry_facts" in tablesWith("Canaryimport"))
        assertEquals(1, ann.accounts.getAccounts().unfinishedDeletions)
        startSync()
    }

    @Test
    fun deletionCompletesAfterACrashBeforeTheEnd() = deletion { ann, bobId ->
        changeLibrary(
            """
            CREATE FUNCTION fail() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''crash''; END';
            CREATE TRIGGER fail BEFORE DELETE ON account_deletion FOR EACH ROW EXECUTE FUNCTION fail()
            """,
        )
        ann.accounts.delete(bobId)
        waitUntil { tablesWith("Canaryimport").isEmpty() && storedCovers().isEmpty() }
        assertEquals(1, ann.accounts.getAccounts().unfinishedDeletions)
        stop()
        changeLibrary("DROP TRIGGER fail ON account_deletion")
        start()
    }

    /** The canary of P-079. */
    @Test
    fun noAnswerAndNoLogHasTheBooksOrTheFriends() = TelemetryRecorder("all-in-one").use { recorder ->
        RealStack(telemetry = recorder.telemetry).use { stack ->
            runBlocking {
                stack.client().register("ann")
                stack.addBob()
                RawBrowser(stack).use { browser ->
                    browser.signIn("ann")
                    val path = "/api/v1/admin/accounts"
                    val list = browser.get(path).text
                    assertTrue("canarybob" in list, list)
                    val id = Regex(""""id":"([^"]+)","userName":"canarybob"""").find(list)!!.groupValues[1]
                    val link = browser.post("$path/$id/password-link", "").text
                    val code = link.substringAfter("#code=").substringBefore('"')
                    val answers = listOf(
                        list, link, browser.delete("$path/$id/password-link").text, browser.put("$path/$id/state", """{"state":"OFF"}""").text,
                        browser.put("$path/$id/state", """{"state":"ACTIVE"}""").text, browser.put("$path/$id/state", """{"state":"OFF"}""").text,
                        browser.delete("$path/$id").text,
                        browser.get("/api/v1/admin/federation/accounts").text, browser.get("/api/v1/admin/federation").text,
                    )
                    for (answer in answers) for (canary in canaries + "cover") assertFalse(canary in answer, "$canary: $answer")
                    waitUntil { "\"unfinishedDeletions\":0" in browser.get(path).text || "unfinishedDeletions" !in browser.get(path).text }

                    val secrets = (canaries + listOf("canarybob", id, code)).associateWith { it }
                    assertEquals("", recorder.leaks(secrets).joinToString("\n"))
                    val console = recorder.console.joinToString("\n")
                    val actions = mapOf(
                        "turned an account off" to 2, "turned an account on" to 1, "deleted an account" to 1, "made a password link" to 1,
                        "canceled a password link" to 1,
                    )
                    for ((action, count) in actions) {
                        assertEquals(count, Regex("An administrator $action\\.").findAll(console).count(), action)
                    }
                }
            }
        }
    }

    /** The gateway has no memory of a session, so the next call finds the end. */
    @Test
    fun offEndsTheSessionsInUse() = stackTest { ann ->
        val (bob, _) = addBob()
        val id = ann.account("canarybob").id
        ann.accounts.setState(id, AccountState.OFF)
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { bob.library.getLibrary() }
        RawBrowser(this).use { browser ->
            fun signIn(name: String, password: String) = browser.post("/api/v1/auth/login", """{"userName":"$name","password":"$password"}""")
            val answers = listOf(signIn("canarybob", PASSWORD), signIn("canarybob", "wrong"), signIn("nobody", PASSWORD))
            assertEquals(setOf(401), answers.map { it.statusCode() }.toSet())
            assertEquals(1, answers.map { it.text }.toSet().size)
        }
        ann.accounts.setState(id, AccountState.ACTIVE)
        // The old session stays over.
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { bob.auth.me() }
        bob.auth.login(LoginRequest("canarybob", PASSWORD))
        assertEquals("Canarytitle", bob.library.getLibrary().editions.single().title)
        assertEquals("cat", bob.friends.getFriends().friends.single().address)
    }

    @Test
    fun aPasswordLinkEndsTheSessionsAndIsStoredAsAHash() {
        val clock = TestClock()
        stackTest(clock = clock) { ann ->
            val (bob, _) = addBob()
            val id = ann.account("canarybob").id
            suspend fun newCode() = assertNotNull(PasswordLink.parse(ann.accounts.createPasswordLink(id).link).valueOrNull()).code
            val code = newCode()
            assertEquals(emptySet(), tablesWith(code))
            client().auth.usePasswordLink(UsePasswordLinkRequest(code, "new password"))
            assertError(401, ApiErrorCode.UNAUTHENTICATED) { bob.auth.me() }

            val expired = newCode()
            clock.advance(1.hours)
            RawBrowser(this).use { browser ->
                fun use(value: String) = browser.post("/api/v1/auth/password-link", """{"code":"$value","newPassword":"new password"}""")
                val answers = listOf(code, expired, "A".repeat(43), "").map(::use)
                assertEquals(setOf(404), answers.map { it.statusCode() }.toSet())
                assertEquals(1, answers.map { it.text }.toSet().size)
            }
        }
    }
}
