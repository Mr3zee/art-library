package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.SafeMessage
import com.google.common.net.InetAddresses
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.withTimeoutOrNull
import org.slf4j.LoggerFactory
import java.net.InetAddress
import java.net.UnknownHostException
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.time.Duration.Companion.seconds

/** The rows of the table of forbidden addresses in "Safe connections" of `docs/federation.md`. */
internal enum class AddressKind { METADATA, LOCAL, PRIVATE, SHARED, LINK, RESERVED, SPECIAL, IPV4_INSIDE_IPV6 }

internal object ForbiddenAddresses {
    /** The first range with an address decides, so `::1` is local and not an IPv4 address inside IPv6. */
    private val RANGES: List<Pair<Network, AddressKind>> = buildList {
        fun add(kind: AddressKind, vararg networks: String) = networks.mapTo(this) { text ->
            val address = InetAddresses.forString(text.substringBefore('/')).address
            checkNotNull(Network.of(address, text.substringAfter('/').toInt())) to kind
        }
        // The services for the virtual machines of a cloud give keys of the account. No setting allows them: AWS, Google, Azure
        // and others use the first one, then EC2 and EKS, Google, Oracle, Scaleway, ECS, Alibaba, Oracle, and Azure.
        add(
            AddressKind.METADATA, "169.254.169.254/32", "fd00:ec2::254/128", "fd00:ec2::23/128", "fd20:ce::254/128",
            "fd00:c1::a9fe:a9fe/128", "fd00:42::42/128", "169.254.170.2/32", "169.254.170.23/32", "100.100.100.200/32",
            "192.0.0.192/32", "168.63.129.16/32",
        )
        add(AddressKind.LOCAL, "0.0.0.0/8", "127.0.0.0/8", "::/128", "::1/128")
        add(AddressKind.PRIVATE, "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7", "fec0::/10")
        add(AddressKind.SHARED, "100.64.0.0/10")
        add(AddressKind.LINK, "169.254.0.0/16", "fe80::/10")
        add(AddressKind.RESERVED, "224.0.0.0/4", "240.0.0.0/4", "ff00::/8")
        add(
            AddressKind.SPECIAL, "192.0.0.0/24", "192.0.2.0/24", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24",
            "192.88.99.0/24", "2001::/23", "2001:db8::/32", "3fff::/20", "100::/64",
        )
        // The JDK and Guava turn an address of this range into an IPv4 address, so its prefix needs the bytes.
        val mapped = ByteArray(16).also { it.fill(0xFF.toByte(), fromIndex = 10, toIndex = 12) }
        add(checkNotNull(Network.of(mapped, 96)) to AddressKind.IPV4_INSIDE_IPV6)
        add(AddressKind.IPV4_INSIDE_IPV6, "::/96", "64:ff9b::/96", "64:ff9b:1::/48", "2002::/16")
    }

    /** All global addresses of IPv6. IANA didn't assign the rest for normal use. */
    private val GLOBAL_IPV6 = checkNotNull(Network.of(ByteArray(16).also { it[0] = 0x20 }, 3))

    /** Returns `null` for a public address. */
    fun kindOf(address: ByteArray): AddressKind? = RANGES.find { (network, _) -> address in network }?.second
        ?: AddressKind.RESERVED.takeIf { address.size == 16 && address !in GLOBAL_IPV6 }
}

/** The host of an endpoint or of a document isn't safe, or it has no address. */
class EndpointException internal constructor(
    val problem: Problem,
    cause: Throwable? = null,
    /** Each forbidden address is one of a private network (split DNS). Only the self-test uses it. */
    val isPrivate: Boolean = false,
) :
    Exception("The endpoint can't be used: $problem", cause), SafeMessage {
    enum class Problem {
        FORBIDDEN_PORT,
        FORBIDDEN_ADDRESS,
        NO_ADDRESS,

        /** More than 64 addresses. No honest host has so many. */
        TOO_MANY_ADDRESSES,

        /** This instance doesn't know its own addresses, so it can't compare them. */
        OWN_ADDRESS_NOT_KNOWN,
    }
}

/** The addresses of the own domain and of the own endpoint. */
sealed interface OwnAddresses {
    class Known(internal val addresses: Set<InetAddress>) : OwnAddresses {
        init {
            require(addresses.isNotEmpty()) { "Use NotKnown when there is no address." }
        }
    }

    /** No endpoint is safe in this state, so each one is rejected. */
    data object NotKnown : OwnAddresses

    companion object {
        /**
         * Asks DNS for all [hosts], which must come from the configuration of this instance. It checks no address, because the
         * own network can answer with a private one (split DNS). Returns [NotKnown] when one host has no address in 5 seconds.
         */
        suspend fun lookUp(hosts: Set<FederationDomain>): OwnAddresses = lookUp(hosts, SystemResolver)

        internal suspend fun lookUp(hosts: Set<FederationDomain>, resolver: HostResolver): OwnAddresses {
            require(hosts.isNotEmpty()) { "The own domain is missing." }
            val addresses = hosts.map { host ->
                val found = try {
                    lookups.lookUp(host, resolver)
                } catch (_: UnknownHostException) {
                    null
                }
                if (found.isNullOrEmpty()) return NotKnown
                found
            }
            return Known(addresses.flatten().toSet())
        }

        private val lookups = Lookups()
    }
}

/** Asks DNS for all addresses of a host. It can block the thread. */
internal fun interface HostResolver {
    /** @throws UnknownHostException when the host has no address */
    fun resolve(host: String): List<InetAddress>
}

internal val SystemResolver = HostResolver { host -> InetAddress.getAllByName(host).toList() }

/** Threads for DNS. A lookup of the JDK ignores a cancellation, so it can end later than the call that waits for it. */
private class Lookups {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(THREADS))

    /** Returns `null` after the time limit. */
    suspend fun lookUp(host: FederationDomain, resolver: HostResolver): List<InetAddress>? =
        withTimeoutOrNull(TIME) { scope.async { resolver.resolve(host.toString()) }.await() }

    private companion object {
        /** The limits for loads allow at most 60 for strangers in a short time. A lookup can take longer than its load. */
        const val THREADS = 64
        val TIME = 5.seconds
    }
}

/** Calls [warn] one time when the own addresses aren't known, and again after each new loss. */
internal class WatchedOwnAddresses(private val supplier: () -> OwnAddresses, private val warn: () -> Unit) : () -> OwnAddresses {
    private val isKnown = AtomicBoolean(true)

    override fun invoke(): OwnAddresses {
        val state = supplier()
        if (state != OwnAddresses.NotKnown) isKnown.set(true) else if (isKnown.getAndSet(false)) warn()
        return state
    }
}

/**
 * Finds the addresses of a host that a stranger selected, and checks each of them. So a stranger can't make this service
 * call an internal system.
 *
 * @param ownAddresses gives the current state for each lookup, or `null` for the self-test
 */
class EndpointResolver internal constructor(
    private val allowed: Set<AddressKind>,
    private val ownAddresses: (() -> OwnAddresses)?,
    private val resolver: HostResolver,
) {
    /**
     * @param allowPrivateAddresses `FEDERATION_ALLOW_PRIVATE_ADDRESSES`. It never allows the own or a local address.
     * @param ownAddresses gives the current state for each lookup. It must return at once.
     */
    constructor(allowPrivateAddresses: Boolean, ownAddresses: () -> OwnAddresses) : this(
        allowedKinds(allowPrivateAddresses),
        WatchedOwnAddresses(ownAddresses) {
            LoggerFactory.getLogger(EndpointResolver::class.java)
                .warn("The own addresses aren't known. This instance can't contact other instances until they are.")
        },
        SystemResolver,
    ) {
        // The warning belongs to the start of the service, and not to the first call.
        val _ = this.ownAddresses?.invoke()
    }

    private val lookups = Lookups()

    /** The same rules with other threads, so slow lookups of one group can't stop another group. */
    internal fun withOwnThreads() = EndpointResolver(allowed, ownAddresses, resolver)

    /**
     * Resolves [host] one time. One forbidden address rejects all of them. The result has at most 4 addresses, because a
     * stranger can list the addresses of a third party, and each one gets a connection. Try them in their order: a host can
     * have an IPv6 address that this network can't reach.
     *
     * @throws EndpointException when the port or an address isn't allowed, or without an address
     */
    suspend fun resolve(host: FederationDomain, port: Int): List<FederationEndpoint> {
        if (!isAllowedPort(port)) throw EndpointException(EndpointException.Problem.FORBIDDEN_PORT)
        val addresses = try {
            lookups.lookUp(host, resolver)
        } catch (e: UnknownHostException) {
            throw EndpointException(EndpointException.Problem.NO_ADDRESS, e)
        }
        if (addresses.isNullOrEmpty()) throw EndpointException(EndpointException.Problem.NO_ADDRESS)
        if (addresses.size > MAX_ADDRESSES) throw EndpointException(EndpointException.Problem.TOO_MANY_ADDRESSES)
        val own = when (val state = ownAddresses?.invoke()) {
            is OwnAddresses.Known -> state.addresses
            OwnAddresses.NotKnown -> throw EndpointException(EndpointException.Problem.OWN_ADDRESS_NOT_KNOWN)
            null -> emptySet()
        }
        val forbidden = addresses.filter { address ->
            val kind = ForbiddenAddresses.kindOf(address.address)
            address in own || kind != null && kind !in allowed
        }
        if (forbidden.isNotEmpty()) {
            val isPrivate = forbidden.all { ForbiddenAddresses.kindOf(it.address) in PRIVATE_KINDS }
            throw EndpointException(EndpointException.Problem.FORBIDDEN_ADDRESS, isPrivate = isPrivate)
        }
        return select(addresses.distinct()).map { FederationEndpoint(host.toString(), it, port) }
    }

    /** Two addresses of each IP version, because the network can have only one version. The order stays. */
    private fun select(addresses: List<InetAddress>): List<InetAddress> {
        val selected = addresses.groupBy { it.address.size }.values.flatMap { it.take(MAX_ADDRESSES_OF_VERSION) }
        return addresses.filter { it in selected }
    }

    companion object {
        private const val MAX_ADDRESSES = 64
        private val PRIVATE_KINDS = setOf(AddressKind.PRIVATE, AddressKind.SHARED)
        private const val MAX_ADDRESSES_OF_VERSION = 2

        /** Only for the self-test, which calls the own address. No other code may use it, because it doesn't check this. */
        fun forSelfTest(allowPrivateAddresses: Boolean) =
            forSelfTest(allowPrivateAddresses, SystemResolver)

        internal fun forSelfTest(allowPrivateAddresses: Boolean, resolver: HostResolver) =
            EndpointResolver(allowedKinds(allowPrivateAddresses), ownAddresses = null, resolver)

        private fun allowedKinds(allowPrivateAddresses: Boolean): Set<AddressKind> =
            if (allowPrivateAddresses) PRIVATE_KINDS else emptySet()

        internal fun isAllowedPort(port: Int): Boolean = port == HTTPS_PORT || port in 1_024..65_535
    }
}

internal const val HTTPS_PORT = 443
