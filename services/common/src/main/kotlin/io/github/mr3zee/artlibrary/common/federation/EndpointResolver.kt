package io.github.mr3zee.artlibrary.common.federation

import com.google.common.net.InetAddresses
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.withTimeoutOrNull
import org.slf4j.LoggerFactory
import java.net.InetAddress
import java.net.UnknownHostException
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
class EndpointException internal constructor(val problem: Problem, cause: Throwable? = null) :
    Exception("The endpoint can't be used: $problem", cause) {
    enum class Problem {
        FORBIDDEN_PORT,
        FORBIDDEN_ADDRESS,
        NO_ADDRESS,

        /** This instance doesn't know its own addresses, so it can't compare them. */
        OWN_ADDRESS_NOT_KNOWN,
    }
}

/** The public addresses of the own domain and of the own endpoint. */
sealed interface OwnAddresses {
    class Known(internal val addresses: Set<InetAddress>) : OwnAddresses {
        init {
            require(addresses.isNotEmpty()) { "Use NotKnown when there is no address." }
        }
    }

    /** No endpoint is safe in this state, so each one is rejected. */
    data object NotKnown : OwnAddresses

    /** Only for the self-test and for the lookup of the own addresses. */
    data object NotChecked : OwnAddresses
}

/** Asks DNS for all addresses of a host. It can block the thread. */
internal fun interface HostResolver {
    /** @throws UnknownHostException when the host has no address */
    fun resolve(host: String): List<InetAddress>
}

/**
 * Finds the addresses of a host that a stranger selected, and checks each of them. So a stranger can't make this service
 * call an internal system.
 *
 * @param ownAddresses gives the current state for each lookup
 */
class EndpointResolver internal constructor(
    private val allowed: Set<AddressKind>,
    private val ownAddresses: () -> OwnAddresses,
    private val resolver: HostResolver,
) {
    /** @param allowPrivateAddresses `FEDERATION_ALLOW_PRIVATE_ADDRESSES`. It never allows the own or a local address. */
    constructor(allowPrivateAddresses: Boolean, ownAddresses: () -> OwnAddresses) : this(
        if (allowPrivateAddresses) setOf(AddressKind.PRIVATE, AddressKind.SHARED) else emptySet(),
        ownAddresses,
        { host -> InetAddress.getAllByName(host).toList() },
    ) {
        if (ownAddresses() == OwnAddresses.NotKnown) {
            LoggerFactory.getLogger(EndpointResolver::class.java)
                .warn("The own public addresses aren't known. This instance can't contact other instances until they are.")
        }
    }

    // A lookup of the JDK ignores a cancellation. Here it can end later than the call that waits for it.
    private val lookups = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(LOOKUPS))

    /** The same rules with other threads, so slow lookups of one group can't stop another group. */
    internal fun withOwnThreads() = EndpointResolver(allowed, ownAddresses, resolver)

    /**
     * Resolves [host] one time. One forbidden address rejects all of them. Try the endpoints in their order: a host can have
     * an IPv6 address that this network can't reach.
     *
     * @throws EndpointException when the port or an address isn't allowed, or without an address
     */
    suspend fun resolve(host: FederationDomain, port: Int): List<FederationEndpoint> {
        if (!isAllowedPort(port)) throw EndpointException(EndpointException.Problem.FORBIDDEN_PORT)
        val addresses = try {
            withTimeoutOrNull(LOOKUP_TIME) { lookups.async { resolver.resolve(host.toString()) }.await() }
        } catch (e: UnknownHostException) {
            throw EndpointException(EndpointException.Problem.NO_ADDRESS, e)
        }
        if (addresses.isNullOrEmpty()) throw EndpointException(EndpointException.Problem.NO_ADDRESS)
        val own = when (val state = ownAddresses()) {
            is OwnAddresses.Known -> state.addresses
            OwnAddresses.NotKnown -> throw EndpointException(EndpointException.Problem.OWN_ADDRESS_NOT_KNOWN)
            OwnAddresses.NotChecked -> emptySet()
        }
        for (address in addresses) {
            val kind = ForbiddenAddresses.kindOf(address.address)
            if (address in own || kind != null && kind !in allowed) throw EndpointException(EndpointException.Problem.FORBIDDEN_ADDRESS)
        }
        return addresses.map { FederationEndpoint(host.toString(), it, port) }
    }

    internal companion object {
        /** The limits for loads allow at most 60 in a short time. A lookup can take longer than its load. */
        private const val LOOKUPS = 64
        private val LOOKUP_TIME = 5.seconds

        fun isAllowedPort(port: Int): Boolean = port == HTTPS_PORT || port in 1_024..65_535
    }
}

internal const val HTTPS_PORT = 443
