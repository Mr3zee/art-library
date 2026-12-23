package io.github.mr3zee.artlibrary.common.federation

import java.util.Hashtable
import javax.naming.Context
import javax.naming.NameNotFoundException
import javax.naming.NamingException
import javax.naming.directory.InitialDirContext
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.withTimeoutOrNull

/** The CAA record of a host. It says which certificate authority, and which account there, can make a certificate for the host. */
enum class CaaState {
    WITH_ACCOUNT,
    WITHOUT_ACCOUNT,
    NO_RECORD,

    /** DNS didn't answer. */
    NOT_KNOWN,
}

internal fun interface CaaRecords {
    suspend fun find(host: FederationDomain): CaaState
}

/**
 * Asks the DNS servers of this computer. The JDK knows no CAA records, so it returns their bytes.
 *
 * @param server `dns:` for the servers of this computer
 */
internal class DnsCaaRecords(private val server: String = "dns:") : CaaRecords {
    // A lookup of the JDK ignores a cancellation. The self-test starts at most two at a time.
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(4))

    override suspend fun find(host: FederationDomain): CaaState =
        withTimeoutOrNull(5.seconds) { scope.async { findClosest(host) }.await() } ?: CaaState.NOT_KNOWN

    /** The closest record wins (RFC 8659). A name above the registrable domain belongs to another owner. */
    private fun findClosest(host: FederationDomain): CaaState {
        val names = generateSequence(host.toString()) { name ->
            name.substringAfter('.').takeIf { name != host.registrable && '.' in name }
        }
        return try {
            val records = names.map(::records).firstOrNull { it.isNotEmpty() } ?: return CaaState.NO_RECORD
            stateOf(records)
        } catch (_: NamingException) {
            CaaState.NOT_KNOWN
        }
    }

    private fun records(name: String): List<ByteArray> {
        val settings = Hashtable<String, String>()
        settings[Context.INITIAL_CONTEXT_FACTORY] = "com.sun.jndi.dns.DnsContextFactory"
        settings[Context.PROVIDER_URL] = server
        settings["com.sun.jndi.dns.timeout.initial"] = "1000"
        settings["com.sun.jndi.dns.timeout.retries"] = "2"
        val context = InitialDirContext(settings)
        try {
            val attribute = context.getAttributes("$name.", arrayOf(TYPE)).get(TYPE) ?: return emptyList()
            return (0 until attribute.size()).mapNotNull { attribute.get(it) as? ByteArray }
        } catch (_: NameNotFoundException) {
            return emptyList()
        } finally {
            context.close()
        }
    }

    internal companion object {
        /** The number of the record type CAA. */
        private const val TYPE = "257"

        /** Reads the data of the records: one byte with flags, the length of the tag, the tag, and the value. */
        fun stateOf(records: List<ByteArray>): CaaState {
            val values = records.mapNotNull { record ->
                val length = record.getOrNull(1)?.toInt()?.and(0xFF) ?: return@mapNotNull null
                if (record.size < 2 + length) return@mapNotNull null
                val tag = record.decodeToString(2, 2 + length).lowercase()
                (tag to record.decodeToString(2 + length, record.size)).takeIf { tag == "issue" || tag == "issuewild" }
            }
            // The value `;` allows nobody. Without an authority in `issue`, the next certificate of the host fails, or everyone can make one.
            val issuers = values.filter { (_, value) -> value.substringBefore(';').isNotBlank() }
            val hasAccounts = issuers.any { (tag, _) -> tag == "issue" } && issuers.all { (_, value) ->
                value.split(';').drop(1).any { it.trim().startsWith("accounturi=") }
            }
            return if (hasAccounts) CaaState.WITH_ACCOUNT else CaaState.WITHOUT_ACCOUNT
        }
    }
}
