package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.auth.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.common.TelemetryRecorder
import java.net.http.HttpResponse
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals

private const val PATH = "/api/v1/auth/opened-letters"

/** The ID of a letter that only one account opened. */
private const val LETTER = "canary-letter"

private suspend fun GatewayClient.open(vararg ids: String) = auth.changeOpenedLetters(ChangeOpenedLettersRequest(opened = ids.toList())).ids

/** The complete answer. Only the time of the server can change. */
private val HttpResponse<ByteArray>.everything: List<Any>
    get() = listOf(statusCode(), text, headers().map().mapKeys { (name) -> name.lowercase() } - "date")

/** The letters that a reader opened are the business of this reader alone (P-263). `TwoInstancesTest` has the rule for other instances. */
class OpenedLetterPrivacyTest {
    /** Not the administrator, who is "ann", not a friend, and nobody without a session. */
    @Test
    fun noOtherAccountGetsTheOpenedLetters() = stackTest {
        val olga = client().also { it.register("olga") }
        val bob = client().also { it.register("bob") }
        bob.friends.sendRequest("olga")
        olga.friends.acceptLetter(olga.friends.getFriends().letters.single().id)
        olga.confirmWhatFriendsSee()
        assertEquals(listOf(LETTER), olga.open(LETTER))

        val id = olga.auth.me().id
        val friend = bob.friends.getFriends().friends.single().id
        val paths = listOf(
            "/auth/opened-letters", "/auth/opened-letters?accountId=$id", "/auth/opened-letters/$id", "/auth/me", "/instance", "/library?wing=BOOKS",
            "/library/sharing", "/friends", "/friends/$friend", "/friends/$friend/library?wing=BOOKS", "/admin/accounts", "/admin/accounts/$id",
            "/admin/federation", "/admin/federation/accounts",
        )
        for (name in listOf("ann", "bob", null)) RawBrowser(this).use { browser ->
            if (name != null) browser.signIn(name)
            for (path in paths) {
                val answer = browser.get("/api/v1$path")
                assertFalse(LETTER in "${answer.everything}", "$name: $path")
            }
            val list = browser.get(PATH)
            assertEquals(if (name == null) 401 else 200, list.statusCode())
            if (name != null) assertEquals("""{"ids":[]}""", list.text)
        }
        assertEquals(listOf(LETTER), olga.auth.openedLetters().ids)
    }

    /** The request can't name an account, and the ID of a letter of another account has no power. */
    @Test
    fun aCallChangesOnlyTheListOfItsSession() = stackTest {
        val olga = client().also { it.register("olga") }
        val id = olga.auth.me().id
        client().register("bob")
        olga.open(LETTER)
        for (name in listOf("ann", "bob")) RawBrowser(this).use { browser ->
            browser.signIn(name)
            assertEquals("""{"ids":["other"]}""", browser.post(PATH, """{"opened":["other"],"gone":["$LETTER"]}""").text)
            assertEquals("""{"ids":["other"]}""", browser.post("$PATH?accountId=$id", """{"gone":["$LETTER"]}""").text)
            assertEquals(400, browser.post(PATH, """{"gone":["$LETTER"],"accountId":"$id"}""").statusCode())
        }
        RawBrowser(this).use { assertEquals(401, it.post(PATH, """{"gone":["$LETTER"]}""").statusCode()) }
        assertEquals(listOf(LETTER), olga.auth.openedLetters().ids)
    }

    /** The answers stay the same byte for byte, and the service with the requests stores nothing about it. */
    @Test
    fun theSenderOfARequestCannotSeeThatItWasOpened() = stackTest {
        val olga = client().also { it.register("olga") }
        val bob = client().also { it.register("bob") }
        bob.friends.sendRequest("olga")
        val letter = olga.friends.getFriends().letters.single().id
        RawBrowser(this).use { browser ->
            browser.signIn("bob")
            fun answers() = listOf("/friends", "/auth/me", "/auth/opened-letters", "/instance", "/library/sharing", "/library?wing=BOOKS")
                .map { browser.get("/api/v1$it").everything } +
                listOf(browser.post("/api/v1/friends/requests", """{"address":"olga"}""").everything)

            // The second request can change the first answer, so the comparison starts after it.
            answers()
            val unopened = answers()
            fun requests() = storedData().filterKeys { it.startsWith("federation.") }
            val stored = requests()
            assertNotEquals(emptyMap(), stored)
            assertEquals(listOf(letter), olga.open(letter))
            assertEquals(unopened, answers())
            assertEquals(stored, requests())
            olga.auth.changeOpenedLetters(ChangeOpenedLettersRequest(gone = listOf(letter)))
            assertEquals(unopened, answers())
        }
    }

    /** Also not after a refusal, an error of the database, whose message has the row, and a failure of the service. */
    @Test
    fun noTelemetryHasTheIdOfALetter() = TelemetryRecorder("all-in-one").use { recorder ->
        RealStack(telemetry = recorder.telemetry).use { stack ->
            RawBrowser(stack).use { browser ->
                fun change(body: String, expected: Int) = assertEquals(expected, browser.post(PATH, body).statusCode(), body)
                val valid = """{"opened":["$LETTER"],"gone":["$LETTER-2"]}"""
                change(valid, 401)
                val registration = """{"userName":"olga","password":"$PASSWORD","displayName":"Olga"}"""
                assertEquals(201, browser.post("/api/v1/auth/register", registration).statusCode())
                change(valid, 200)
                assertEquals("""{"ids":["$LETTER"]}""", browser.get(PATH).text)
                change("""{"opened":["$LETTER not valid"]}""", 400)
                change("""{"gone":["$LETTER${"a".repeat(100)}"]}""", 400)
                change("""{"opened":[${List(101) { "\"$LETTER-$it\"" }.joinToString()}]}""", 400)
                change("""{"opened":["$LETTER""", 400)
                change("""{"$LETTER":[]}""", 400)
                stack.changeLibrary("ALTER TABLE opened_letter ADD CONSTRAINT no_canary CHECK (letter_id NOT LIKE '%failed%')")
                change("""{"opened":["$LETTER-failed"]}""", 500)
                stack.stopLibrary()
                change(valid, 503)
            }
        }
        assertEquals("", recorder.leaks(mapOf("ID of a letter" to LETTER)).joinToString("\n"))
        // The recorder saw the calls and the error, so the empty result means something.
        for (text in listOf("ChangeOpenedLetters", "GetOpenedLetters", "/auth/(session)/opened-letters")) assertContains(recorder.exported("traces"), text)
        for (log in listOf(recorder.console.joinToString("\n"), recorder.exported("logs"))) assertContains(log, "constraint no_canary")
    }

    @Test
    fun theOpenedLettersGoWithTheAccount() = stackTest { ann ->
        val olga = client().also { it.register("olga") }
        val bob = client().also { it.register("bob") }
        olga.open(LETTER)
        bob.open("letter-of-bob")
        fun places(id: String) = storedData().filterValues { rows -> rows.any { id in it } }.keys
        assertEquals(setOf("library.opened_letter"), places(LETTER))

        val id = olga.auth.me().id
        ann.accounts.setState(id, AccountState.OFF)
        ann.accounts.delete(id)
        assertEquals(emptySet(), places(LETTER))
        assertEquals(listOf("letter-of-bob"), bob.auth.openedLetters().ids)
    }
}
