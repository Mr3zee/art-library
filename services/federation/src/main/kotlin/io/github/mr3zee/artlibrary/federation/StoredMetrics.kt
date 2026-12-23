package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.common.federation.FEDERATION_METER
import io.github.mr3zee.artlibrary.federation.friends.FriendStore
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState
import io.github.mr3zee.artlibrary.federation.friends.isPausedByKey
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.federation.peers.PeerStore
import io.github.mr3zee.artlibrary.federation.remote.Outbox
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.common.Attributes
import kotlin.time.Clock
import kotlin.time.Duration

/**
 * The metrics about the rows of the database: the outgoing messages, and the friendships with other instances. They are totals of all accounts and
 * all instances, so no label shows a user or an instance.
 *
 * The values are the ones of the last [refresh], so the export of the metrics never reads the database.
 */
internal class StoredMetrics(
    telemetry: OpenTelemetry,
    private val database: ServiceDatabase,
    private val instance: Instance,
    private val clock: Clock,
) : AutoCloseable {
    enum class State { ACTIVE, PAUSED, CONFIRMING, SENT, RECEIVED }

    /** Why a friendship is paused. With several reasons, the first one counts. */
    enum class PauseCause { RULE, ACCOUNT, KEY }

    private class Values(val waiting: Int, val oldest: Duration, val states: Map<State, Int>, val causes: Map<PauseCause, Int>)

    @Volatile
    private var values: Values? = null

    private val meter = telemetry.getMeter(FEDERATION_METER)
    private val gauges: List<AutoCloseable> = listOf(
        meter.gaugeBuilder("artlibrary.federation.outbox.waiting").ofLongs()
            .setDescription("Messages that wait for another instance")
            .buildWithCallback { gauge -> values?.let { gauge.record(it.waiting.toLong()) } },
        meter.gaugeBuilder("artlibrary.federation.outbox.age").setUnit("s")
            .setDescription("The age of the oldest message to an instance that answers. Zero without a message.")
            .buildWithCallback { gauge -> values?.let { gauge.record(it.oldest.inWholeSeconds.toDouble()) } },
        meter.gaugeBuilder("artlibrary.federation.friendships").ofLongs()
            .setDescription("Friendships and requests with other instances")
            .buildWithCallback { gauge ->
                values?.states?.forEach { (state, count) -> gauge.record(count.toLong(), Attributes.of(STATE, state.name)) }
            },
        meter.gaugeBuilder("artlibrary.federation.paused").ofLongs()
            .setDescription("Paused friendships with other instances")
            .buildWithCallback { gauge ->
                values?.causes?.forEach { (cause, count) -> gauge.record(count.toLong(), Attributes.of(CAUSE, cause.name)) }
            },
    )

    suspend fun refresh() {
        val now = clock.nowInMicros()
        values = database.query {
            val peers = PeerStore.all().associateBy { it.domain.toString() }
            val disabled = instance.disabledAccountIds()
            val messages = Outbox.startTimes(now)
            val oldest = messages.filter { (domain, _) -> peers[domain]?.isOffline != true }.minOfOrNull { it.second }

            val states = mutableMapOf<State, Int>()
            val causes = mutableMapOf<PauseCause, Int>()
            for (record in FriendStore.liveWithOtherInstances(now)) {
                val domain = checkNotNull(record.friend.domain)
                val cause = when {
                    record.state != FriendshipState.ACTIVE -> null
                    !instance.allows(domain) -> PauseCause.RULE
                    record.accountId in disabled -> PauseCause.ACCOUNT
                    record.isPausedByKey(peers[domain]?.keys?.current) -> PauseCause.KEY
                    else -> null
                }
                val state = when (record.state) {
                    FriendshipState.ACTIVE -> if (cause == null) State.ACTIVE else State.PAUSED
                    FriendshipState.CONFIRMING -> State.CONFIRMING
                    FriendshipState.SENT -> State.SENT
                    FriendshipState.RECEIVED -> State.RECEIVED
                    // A declined request is visible nowhere (P-059).
                    FriendshipState.DECLINED, FriendshipState.ENDED -> continue
                }
                states.merge(state, 1, Int::plus)
                cause?.let { causes.merge(it, 1, Int::plus) }
            }
            // A state without a row is zero, so the last value doesn't stay in a graph.
            Values(
                messages.size, oldest?.let { now - it } ?: Duration.ZERO,
                State.entries.associateWith { states[it] ?: 0 }, PauseCause.entries.associateWith { causes[it] ?: 0 },
            )
        }
    }

    override fun close() = closeAll(gauges)

    private companion object {
        val STATE: AttributeKey<String> = AttributeKey.stringKey("state")
        val CAUSE: AttributeKey<String> = AttributeKey.stringKey("cause")
    }
}
