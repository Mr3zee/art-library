package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.federation.CallKind
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.DocumentLoader
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.common.federation.FederationException
import io.github.mr3zee.artlibrary.common.federation.FederationReason
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.KeyRotation
import io.github.mr3zee.artlibrary.common.federation.OwnCalls
import io.github.mr3zee.artlibrary.common.federation.TestAddresses
import io.github.mr3zee.artlibrary.common.federation.RequestSigner
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.federation.remote.CallFailure
import io.github.mr3zee.artlibrary.federation.remote.Caller
import io.github.mr3zee.artlibrary.federation.remote.Destination
import io.github.mr3zee.artlibrary.federation.remote.InstanceCalls
import io.github.mr3zee.artlibrary.federation.remote.InstanceConnections
import io.github.mr3zee.artlibrary.federation.remote.InstanceNetwork
import io.github.mr3zee.artlibrary.federation.v1.ConfirmFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.ConfirmFriendshipResponse
import io.github.mr3zee.artlibrary.federation.v1.EndFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesResponse
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverResponse
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.Wing as LibraryWing
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import kotlin.random.Random
import kotlin.time.Duration.Companion.seconds
import kotlin.uuid.Uuid
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.statusCode

internal fun domain(text: String): FederationDomain = checkNotNull(FederationDomain.parse(text)) { text }

/** What the network does with one call. */
internal enum class Fate {
    ARRIVES,
    REQUEST_LOST,
    ANSWER_LOST,

    /** The caller gives up, and the request arrives later. */
    LATE,

    /** A proxy, or an attacker on the network, answers with NOT_FOUND. The answer has no valid signature. */
    FORGED,
}

/** @property request the message, or `null` for `GetCapabilities` */
internal class SentCall(val from: String, val to: String, val request: Any?, val endpoints: List<String> = emptyList())

/**
 * The network between the services of a test. It has the rules of the real transport: the receiver knows the key of the caller or
 * loads its document after an answer without a signature, and the caller accepts only an answer of the expected key.
 */
internal class TestNetwork {
    val instances = ConcurrentHashMap<String, TestFederation>()

    /** A document in place of the one of the instance: another owner of the domain, a cache, or a failure. */
    val documents = ConcurrentHashMap<String, () -> DocumentLoad>()

    /** The instance signs with this key: another owner of the domain. */
    val keys = ConcurrentHashMap<String, InstanceKey>()

    /** A home router often doesn't connect the own public address from inside. */
    val withoutWayToItself: MutableSet<String> = ConcurrentHashMap.newKeySet()

    val offline: MutableSet<String> = ConcurrentHashMap.newKeySet()
    val calls: MutableList<SentCall> = java.util.Collections.synchronizedList(mutableListOf())
    val loads: MutableList<Pair<String, String>> = java.util.Collections.synchronizedList(mutableListOf())
    var fate: (SentCall) -> Fate = { Fate.ARRIVES }

    /** Runs after the handler of the receiver and before the caller gets the answer. */
    var beforeAnswer: suspend (SentCall) -> Unit = {}

    /** A hostile instance signs any answer to a visit. The service still builds the real one first. */
    var changeLibrary: suspend (List<ReadSharedLibraryResponse>) -> List<ReadSharedLibraryResponse> = { it }
    var changeCover: suspend (List<ReadSharedCoverResponse>) -> List<ReadSharedCoverResponse> = { it }

    private val late = mutableListOf<suspend () -> Unit>()

    /** The requests that are still on their way arrive in any order. A signature is valid for 5 minutes, so they can't be older. */
    suspend fun deliverLateRequests(random: Random) {
        val requests = late.toList().shuffled(random)
        late.clear()
        for (request in requests) {
            try {
                request()
            } catch (_: CallFailure) {
                // Nobody waits for the answer.
            }
        }
    }

    fun dropLateRequests() = late.clear()

    fun of(own: String): InstanceNetwork = object : InstanceNetwork {
        override fun createLoader() = DocumentLoader { load(own, it.toString()) }
        override suspend fun loadOwnDocument(domain: FederationDomain) =
            if (own in withoutWayToItself) DocumentLoad.Failed(DocumentLoad.Problem.CONNECTION) else load(own, domain.toString())
        override fun createProbes(domain: FederationDomain, endpoint: PublicEndpoint, signer: RequestSigner, ownCalls: OwnCalls) =
            // DNS has no address for any host.
            TestAddresses(emptySet(), emptyList())
                .createProbes(domain, 443, endpoint.host, endpoint.port, OpenTelemetry.noop(), signer, ownCalls)

        override fun createCalls(signer: RequestSigner, connections: InstanceConnections) = Calls(own)
        override suspend fun refreshOwnAddresses() = true
    }

    private suspend fun load(from: String, domain: String): DocumentLoad {
        loads += from to domain
        documents[domain]?.let { return it() }
        val instance = instances[domain]
        if (instance == null || domain in offline) return DocumentLoad.Failed(DocumentLoad.Problem.CONNECTION)
        // The web server of the instance answers with an error. An exception here would be an error of the caller.
        val text = try {
            instance.contact.keys.publicDocument()
        } catch (_: IllegalArgumentException) {
            null
        }
        val document = text?.let { InstanceDocument.parse(it.encodeToByteArray(), domain(domain)) }
        return document?.let(DocumentLoad::Loaded) ?: DocumentLoad.Failed(DocumentLoad.Problem.CONTENT)
    }

    private inner class Calls(private val own: String) : InstanceCalls {
        override suspend fun getCapabilities(to: Destination): GetCapabilitiesResponse =
            call(to, null) { receiver, caller -> receiver.contact.capabilities.capabilities(caller) }

        override suspend fun requestFriendship(to: Destination, request: RequestFriendshipRequest) =
            call(to, request) { receiver, caller -> receiver.contact.messages.request(caller, request) }

        override suspend fun confirmFriendship(to: Destination, request: ConfirmFriendshipRequest): ConfirmFriendshipResponse =
            call(to, request) { receiver, caller -> receiver.contact.messages.confirm(caller, request) }

        override suspend fun endFriendship(to: Destination, request: EndFriendshipRequest) =
            call(to, request) { receiver, caller -> receiver.contact.messages.end(caller, request) }

        override suspend fun <T> readSharedLibrary(
            to: Destination, request: ReadSharedLibraryRequest, check: (List<ReadSharedLibraryResponse>) -> T,
        ): T = check(call(to, request) { receiver, caller ->
            changeLibrary(receiver.contact.sharedLibraries.readLibrary(caller, request).toList())
        })

        override suspend fun <T> readSharedCover(
            to: Destination, request: ReadSharedCoverRequest, check: (List<ReadSharedCoverResponse>) -> T,
        ): T = check(call(to, request) { receiver, caller -> changeCover(receiver.contact.sharedLibraries.readCover(caller, request).toList()) })

        private suspend fun <T> call(to: Destination, request: Any?, handle: suspend (TestFederation, Caller) -> T): T {
            val sent = SentCall(own, to.domain.toString(), request, to.endpoints.map { "${it.host}:${it.port}" }).also { calls += it }
            val fate = fate(sent)
            if (fate == Fate.LATE) late += { receive(own, to, handle) }
            if (fate == Fate.FORGED) throw unsigned(GrpcStatusCode.NOT_FOUND)
            if (fate == Fate.REQUEST_LOST || fate == Fate.LATE) throw unsigned(GrpcStatusCode.UNAVAILABLE)
            val answer = runCatching { receive(own, to, handle) }
            beforeAnswer(sent)
            if (fate == Fate.ANSWER_LOST) throw unsigned(GrpcStatusCode.UNAVAILABLE)
            return answer.getOrThrow()
        }
    }

    private suspend fun <T> receive(from: String, to: Destination, handle: suspend (TestFederation, Caller) -> T): T {
        val name = to.domain.toString()
        val receiver = instances[name]
        if (receiver == null || name in offline) throw unsigned(GrpcStatusCode.UNAVAILABLE)
        val callerKey = keys[from]?.publicKey ?: instances.getValue(from).key
        val receiverKey = keys[name]?.publicKey ?: receiver.key
        val peers = receiver.contact.peers
        val known = peers.key(domain(from), callerKey.id)
        if (known == null) {
            peers.update(domain(from), load(name, from))
            throw unsigned(GrpcStatusCode.UNAUTHENTICATED)
        }
        if (receiverKey != to.key) throw unsigned(GrpcStatusCode.UNAVAILABLE, hasUnknownKey = true)
        if (!peers.isAllowed(domain(from))) throw FederationException(FederationError.INSTANCE_NOT_ALLOWED).toFailure()
        return try {
            handle(receiver, Caller(domain(from), known))
        } catch (e: FederationException) {
            throw e.toFailure()
        } catch (e: GrpcStatusException) {
            throw CallFailure(isSigned = true, e.status.statusCode)
        }
    }

    /** Runs the jobs of all instances until nothing changes. */
    suspend fun settle() {
        do {
            val before = calls.size + loads.size
            for (instance in instances.values) {
                instance.contact.messages.handleInbox()
                instance.contact.delivery.run()
                instance.contact.messages.handleInbox()
            }
        } while (calls.size + loads.size != before)
    }
}

internal fun unsigned(code: GrpcStatusCode, hasUnknownKey: Boolean = false) =
    CallFailure(isSigned = false, code, hasUnknownKey = hasUnknownKey)

internal fun FederationException.toFailure(): CallFailure {
    val (code, reason) = when (error) {
        FederationError.NOT_FRIENDS -> GrpcStatusCode.NOT_FOUND to FederationReason.NOT_FRIENDS
        FederationError.NO_REQUEST -> GrpcStatusCode.NOT_FOUND to null
        FederationError.FRIENDSHIP_PAUSED -> GrpcStatusCode.FAILED_PRECONDITION to FederationReason.FRIENDSHIP_PAUSED
        FederationError.INSTANCE_NOT_ALLOWED -> GrpcStatusCode.PERMISSION_DENIED to FederationReason.INSTANCE_NOT_ALLOWED
        FederationError.RATE_LIMITED -> GrpcStatusCode.RESOURCE_EXHAUSTED to FederationReason.RATE_LIMITED
        FederationError.INVALID_ARGUMENT -> GrpcStatusCode.INVALID_ARGUMENT to null
        FederationError.NO_COVER -> GrpcStatusCode.NOT_FOUND to FederationReason.NO_COVER
        FederationError.LIBRARY_TOO_LARGE -> GrpcStatusCode.RESOURCE_EXHAUSTED to FederationReason.LIBRARY_TOO_LARGE
        FederationError.ABORTED -> GrpcStatusCode.ABORTED to null
        FederationError.UNAVAILABLE -> GrpcStatusCode.UNAVAILABLE to null
    }
    return CallFailure(isSigned = true, code, reason, retryAfter)
}

/** The numbers of the endpoints in the documents of the tests. They are higher than the ones of a service, which come from the clock. */
private val endpointsVersions = AtomicLong(10_000_000_000)

/** A document of [domain]. Each key signs the next one. A later document has a higher number for its endpoints. */
internal fun documentOf(
    domain: String,
    vararg keys: InstanceKey,
    host: String = domain,
    isSigned: Boolean = true,
    version: Long = endpointsVersions.incrementAndGet(),
): InstanceDocument {
    val signed = keys.mapIndexed { index, key ->
        InstanceDocument.SignedKey(key.publicKey, keys.getOrNull(index - 1)?.let { KeyRotation.sign(domain(domain), it, key.publicKey) })
    }
    val text = InstanceDocument.write(domain(domain), signed, domain(host), 443, version, keys.last())
        .let { if (isSigned) it else it.replace("endpoints_signature", "nothing") }
    return checkNotNull(InstanceDocument.parse(text.encodeToByteArray(), domain(domain)))
}

internal fun loaded(document: InstanceDocument): () -> DocumentLoad = { DocumentLoad.Loaded(document) }

internal val FAILED_LOAD: () -> DocumentLoad = { DocumentLoad.Failed(DocumentLoad.Problem.CONNECTION) }

/** Two instances with one clock. */
/** @param wings the wings that each instance has */
internal class TwoInstances(val clock: TestClock = TestClock(), wings: Map<String, List<LibraryWing>> = emptyMap()) : AutoCloseable {
    val network = TestNetwork()
    private val libraries = listOf("a.example", "b.example").associateWith { domain ->
        FakeLibrary().apply { wings[domain]?.let { wingsOfInstance = it } }
    }
    val a = TestFederation("a.example", clock = clock, network = network, library = libraries.getValue("a.example"))
    val b = TestFederation("b.example", clock = clock, network = network, library = libraries.getValue("b.example"))

    val ann = a.person("ann")
    val kim = b.person("kim")

    /** The first call to an instance fails, because it doesn't know the key of the caller. The next one is 5 seconds later. */
    suspend fun settle() {
        network.settle()
        clock.advance(6.seconds)
        network.settle()
    }

    suspend fun befriend() {
        ann.send("kim@b.example")
        settle()
        kim.accept(kim.view().letters.single().id)
        settle()
    }

    /** The other owner of a domain signs with [key] and shows it in the document. */
    fun takeOver(domain: String, key: InstanceKey) {
        network.keys[domain] = key
        network.documents[domain] = loaded(documentOf(domain, key))
    }

    fun giveBack(domain: String) {
        network.keys.remove(domain)
        network.documents.remove(domain)
    }

    override fun close() {
        a.close()
        b.close()
    }
}

internal fun twoInstances(wings: Map<String, List<LibraryWing>> = emptyMap(), test: suspend TwoInstances.() -> Unit) =
    TwoInstances(wings = wings).use { runBlocking { it.test() } }

internal fun TestFederation.states(): List<String> =
    select("SELECT state FROM friendship WHERE friend_domain IS NOT NULL AND state <> 'ENDED' ORDER BY sequence") { it.getString(1) }

/** Another instance that the test writes by hand. */
internal class Stranger(private val app: TestFederation, val domain: String, var key: InstanceKey = InstanceKey.generate()) {
    val caller get() = Caller(domain(domain), key.publicKey)

    /** The receiver has the key of the stranger, as after the first failed signature. */
    suspend fun introduce() = apply { app.contact.peers.update(domain(domain), DocumentLoad.Loaded(documentOf(domain, key))) }

    /** Returns `null`, or the error of the answer. */
    private suspend fun send(call: suspend () -> Unit): FederationError? = try {
        call()
        null
    } catch (e: FederationException) {
        e.error
    }

    suspend fun request(to: String, id: Uuid = Uuid.random(), from: String = "eve", proof: ByteArray? = null, name: String = "Eve") = send {
        app.contact.messages.request(caller, RequestFriendshipRequest {
            friendshipId = ByteString(id.toByteArray())
            senderUserName = from
            senderDisplayName = name
            recipientUserName = to
            proof?.let { inviteProof = ByteString(it) }
        })
    }

    suspend fun confirm(to: String, id: Uuid, from: String = "eve", superseded: Uuid? = null, name: String = "Eve") = send {
        app.contact.messages.confirm(caller, ConfirmFriendshipRequest {
            friendshipId = ByteString(id.toByteArray())
            accepterUserName = from
            accepterDisplayName = name
            requesterUserName = to
            superseded?.let { supersededFriendshipId = ByteString(it.toByteArray()) }
        })
    }

    suspend fun end(to: String, id: Uuid, from: String = "eve") = send {
        app.contact.messages.end(caller, EndFriendshipRequest {
            friendshipId = ByteString(id.toByteArray())
            senderUserName = from
            recipientUserName = to
        })
    }

    suspend fun read(id: Uuid, from: String = "eve") = send {
        app.contact.messages.authorizeRead(caller, ByteString(id.toByteArray()), from, CallKind.LIBRARY)
    }

    fun library(
        id: Uuid,
        from: String = "eve",
        version: ByteString? = null,
        token: ByteString? = null,
        wing: Wing = Wing.BOOKS,
        features: List<String> = emptyList(),
    ): Flow<ReadSharedLibraryResponse> =
        app.contact.sharedLibraries.readLibrary(caller, ReadSharedLibraryRequest {
            friendshipId = ByteString(id.toByteArray())
            readerUserName = from
            version?.let { knownVersion = it }
            token?.let { pageToken = it }
            this.wing = wing
            this.features = features
        })

    fun cover(id: Uuid, item: String, from: String = "eve"): Flow<ReadSharedCoverResponse> =
        app.contact.sharedLibraries.readCover(caller, ReadSharedCoverRequest {
            friendshipId = ByteString(id.toByteArray())
            readerUserName = from
            itemId = item
        })

    /** Returns the error of the answer, or the number of its messages. */
    suspend fun outcome(answer: Flow<*>): String {
        var messages = 0
        return send { answer.collect { messages++ } }?.name ?: "$messages messages"
    }

    /** The stranger is a friend of [person] after this. Returns the ID of the friendship. */
    suspend fun befriend(person: Person, from: String = "eve"): Uuid {
        introduce()
        val id = Uuid.random()
        request(person.name, id, from)
        app.contact.messages.handleInbox()
        person.acceptFrom(from)
        read(id, from)
        return id
    }
}

/** The ID of the friendship that the other instance knows. */
internal fun TestFederation.friendshipId(address: String): Uuid = select(
    """
    SELECT friendship_id FROM friendship WHERE state <> 'ENDED' AND NOT is_waiting
        AND friend_user_name = '${address.substringBefore('@')}' AND friend_domain = '${address.substringAfter('@')}'
    """,
) { Uuid.parse(it.getString(1)) }.single()

internal fun TestFederation.outbox(): List<String> = select("SELECT kind FROM outbox ORDER BY id") { it.getString(1) }
