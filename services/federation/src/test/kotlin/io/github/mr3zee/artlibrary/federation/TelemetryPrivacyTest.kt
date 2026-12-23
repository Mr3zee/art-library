package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.TelemetryRecorder
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.RequestSigner
import io.github.mr3zee.artlibrary.federation.remote.CallFailure
import io.github.mr3zee.artlibrary.federation.remote.Destination
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryService
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.AddInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.FederationMode
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.RuleList
import io.github.mr3zee.artlibrary.friends.v1.RunSelfTestRequest
import io.github.mr3zee.artlibrary.friends.v1.SelfTestCheck
import io.github.mr3zee.artlibrary.friends.v1.SelfTestOutcome
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.SetFederationModeRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException

/** The telemetry of a service with a friend on another instance. The export and the console must not show who the friend is. */
class TelemetryPrivacyTest {
    private val friendDomain = "canary-friend.example"
    private val tls = TlsInstances(listOf("own.example", friendDomain))

    private suspend fun waitUntil(isDone: () -> Boolean) = withTimeout(40.seconds) { while (!isDone()) delay(100.milliseconds) }

    @Test
    fun nothingShowsAFriend() = tls.Instance(friendDomain).use { other ->
        // The other service is in the same process. It writes its own domain only at the start, before the recorder.
        TelemetryRecorder("federation").use { recorder ->
            val secrets = mutableMapOf<String, String>()
            tls.Instance("own.example", recorder.telemetry).use { own -> runBlocking { act(own, other, recorder, secrets) } }

            val (domain, others) = recorder.leaks(secrets).partition { ": domain: " in it }
            assertEquals("", others.joinToString("\n"))
            // The administrator needs the domain when somebody uses it without its key.
            assertTrue(domain.isNotEmpty())
            assertEquals("", domain.filter { "A request in the name of $friendDomain has no valid signature" !in it }.joinToString("\n"))
            assertEquals(setOf("logs", "console"), domain.map { it.substringBefore(':') }.toSet())
            assertContains(recorder.exported("traces"), "artlibrary.federation.v1.FriendshipService/ConfirmFriendship")
            for (call in listOf("ReadSharedLibrary", "ReadSharedCover")) {
                assertContains(recorder.exported("traces"), "artlibrary.federation.v1.SharedLibraryService/$call")
            }
            val metrics = recorder.exported("metrics")
            // Without an entry in the list of `TelemetryRedaction.kt`, a label disappears without an error.
            for (name in listOf(
                "rejected_requests", "calls", "document.loads", "outbox.waiting", "outbox.age", "friendships", "paused", "nonces.used", "limited",
            )) assertContains(metrics, "artlibrary.federation.$name")
            for (label in listOf("step", "direction", "method", "status", "reason", "cause", "result", "state")) assertContains(metrics, label)
            for (value in listOf("ReadSharedCover", "OUT", "UNAUTHENTICATED", "SIGNATURE", "SUCCESS", "NO_COVER")) assertContains(metrics, value)
            // The name of the metric also has this text, so the label needs its complete form: the end of the key, the length, and the value.
            assertTrue(Regex("limit\\x12.{1,3}SOURCE", RegexOption.DOT_MATCHES_ALL).containsMatchIn(metrics))
        }
    }

    private suspend fun act(
        own: TlsInstances.Instance, other: TlsInstances.Instance, recorder: TelemetryRecorder, secrets: MutableMap<String, String>,
    ) {
        val app = own.service
        val me = app.person("canary-me")
        val friend = other.service.person("canary-friend-name")
        friend.owner.rename("Canary Display")
        val ticket = me.createInvite().ticket
        friend.send("canary-me@own.example", ticket.code, ticket.keyId)
        me.waitFor { it.friends.size == 1 }
        friend.waitFor { it.friends.size == 1 }
        val unused = me.createInvite()
        me.revoke(unused.inviteId)
        me.send("canary-unknown@$friendDomain", unused.ticket.code, "c".repeat(26))
        secrets += mapOf(
            "revoked code" to unused.ticket.code, "revoked invite" to unused.inviteId, "unknown user" to "canary-unknown",
            "key of a wrong link" to "c".repeat(26),
        )
        val id = app.friendshipId("canary-friend-name@$friendDomain")
        secrets += mapOf(
            "own user" to "canary-me", "friend" to "canary-friend-name", "display name" to "Canary Display", "domain" to friendDomain,
            "invite code" to ticket.code, "friendship" to id.toString(), "friendship in hex" to id.toHexString(), "account" to me.owner.id,
        )

        // Both directions of a visit: the friend reads this library, and the own user reads the one of the friend.
        val book = FakeBook(reviews = listOf("canary review"))
        me.owner.setBooks { listOf(book) }
        friend.owner.setBooks { listOf(book) }
        for (instance in listOf(own, other)) instance.service.catalog.image = testImage()
        app.catalog.padding = "canary title"
        val (ownFriendId, otherFriendId) = me.friendId("canary-friend-name") to friend.friendId("canary-me")
        assertEquals(1, me.visit(ownFriendId).items().size)
        assertEquals(1, friend.visit(otherFriendId).items().size)
        assertTrue(me.cover(ownFriendId, book.id).size > 1 && friend.cover(otherFriendId, book.id).size > 1)
        assertFailsWith<GrpcStatusException> { friend.cover(otherFriendId, "canary-item") }
        secrets += mapOf(
            "review" to "canary review", "title" to "canary title", "book" to book.id, "edition" to book.editionId, "item" to "canary-item",
            "card" to ownFriendId,
        )
        // A failure of a dependency during a read of the friend.
        app.library.beforeCounter = { error("canary failure") }
        assertEquals(RoomClosedReason.OFFLINE, friend.visit(otherFriendId).closed())
        app.library.beforeCounter = {}

        // The actions of the administrator, and the self-test.
        secrets["rule"] = "canary-rule.example"
        app.settings.addInstanceRule(AddInstanceRuleRequest { list = RuleList.BLOCK; pattern = "canary-rule.example" })
        app.settings.setAccountFederation(SetAccountFederationRequest { accountId = me.owner.id; enabled = true })
        app.settings.setFederationMode(SetFederationModeRequest { mode = FederationMode.OPEN })
        assertEquals(SelfTestOutcome.OK, app.settings.runSelfTest(RunSelfTestRequest {}).results.single { it.check == SelfTestCheck.SIGNED_CALL }.outcome)

        // PostgreSQL puts the values of the row into its error.
        app.execute("ALTER TABLE friendship ADD CONSTRAINT no_canary CHECK (friend_user_name <> 'canary-stranger')")
        val stranger = other.service.person("canary-stranger")
        secrets["stranger"] = "canary-stranger"
        stranger.send("canary-me@own.example")
        waitUntil { "SQL state 23514, constraint no_canary" in recorder.console.joinToString("\n") }

        // Somebody without the key uses the domain of the friend.
        val to = Destination(domain("own.example"), listOf(own.endpoint), app.key)
        val forged = InstanceKey.generate()
        val calls = tls.calls(RequestSigner(domain(friendDomain)) { forged })
        assertEquals(GrpcStatusCode.UNAUTHENTICATED, assertFailsWith<CallFailure> { calls.getCapabilities(to) }.code)
        // It continues until its address reaches the limit.
        val codes = generateSequence { runBlocking { assertFailsWith<CallFailure> { calls.getCapabilities(to) }.code } }
        assertTrue(codes.take(100).any { it == GrpcStatusCode.RESOURCE_EXHAUSTED })

        // The gauges end with the service.
        app.server.metrics.refresh()
        recorder.exported("metrics")

        // The friend isn't reachable.
        other.service.server.close()
        me.remove(me.view().friends.single().id)
        // The other service also writes about a failed call to this one, but with another status.
        waitUntil { recorder.console.any { "A call to another instance failed" in it && "UNAUTHENTICATED" !in it } }
    }
}
