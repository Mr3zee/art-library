package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.RequestSigner
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.federation.remote.CallFailure
import io.github.mr3zee.artlibrary.federation.remote.Destination
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class TlsTest {
    private val instances = TlsInstances()

    @Test
    fun becomesFriendsOverTheNetwork() = instances.Instance("a.example").use { a ->
        instances.Instance("b.example").use { b ->
            runBlocking {
                val ann = a.service.person("ann")
                val kim = b.service.person("kim")
                val ticket = kim.createInvite().ticket
                ann.send("kim@b.example", ticket.code, ticket.keyId)
                for (person in listOf(ann, kim)) person.waitFor { it.friends.singleOrNull()?.condition == FriendCondition.OPEN }

                // A new key of one side needs no action of a user.
                val old = b.service.key
                b.service.settings.startKeyRotation(StartKeyRotationRequest {})
                assertTrue(b.service.key != old)
                kim.removeFriend("ann")
                ann.waitFor { it.friends.isEmpty() }

                rejectsStrangers(a, b)
            }
        }
    }

    private suspend fun rejectsStrangers(a: TlsInstances.Instance, b: TlsInstances.Instance) {
        // A stranger signs in the name of a known instance.
        val forged = InstanceKey.generate()
        val to = Destination(domain("a.example"), listOf(a.endpoint), a.service.key)
        val failure = assertFailsWith<CallFailure> { instances.calls(RequestSigner(domain("b.example")) { forged }).getCapabilities(to) }
        assertEquals(Triple(false, GrpcStatusCode.UNAUTHENTICATED, null), Triple(failure.isSigned, failure.code, failure.reason))

        // The answer has another key than the expected one.
        val real = instances.calls(RequestSigner(domain("b.example")) { b.service.contact.keys.current })
        val wrong = Destination(to.domain, to.endpoints, forged.publicKey)
        val unproven = assertFailsWith<CallFailure> { real.getCapabilities(wrong) }
        assertTrue(!unproven.isSigned && unproven.hasUnknownKey)
        assertEquals(listOf("friend-invites"), real.getCapabilities(to).features)

        // The name has no address, or the address is the own one.
        val nowhere = Destination(to.domain, listOf(PublicEndpoint(domain("c.example"), 443)), to.key)
        assertEquals(GrpcStatusCode.UNAVAILABLE, assertFailsWith<CallFailure> { real.getCapabilities(nowhere) }.code)
    }
}
