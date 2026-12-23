package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.federation.StrangerMessageTable
import java.time.LocalDate
import java.time.ZoneOffset
import kotlin.time.Instant
import kotlin.time.toJavaInstant
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.lessEq
import org.jetbrains.exposed.v1.core.plus
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.upsert

/**
 * Counts the messages from domains without a friendship. Each message leaves a row for about 30 days, so the limit bounds the rows of one
 * owner. All functions need a transaction.
 */
internal object StrangerMessages {
    /** For one registrable domain. */
    const val MAX_IN_PERIOD = 500
    private const val PERIOD_DAYS = 31L

    /** Counts one message. Returns false above the limit. Then the transaction must fail, so the message doesn't count. */
    fun add(owner: String, now: Instant): Boolean {
        val today = now.day()
        StrangerMessageTable.upsert(
            StrangerMessageTable.owner, StrangerMessageTable.day,
            onUpdate = { it[StrangerMessageTable.messages] = StrangerMessageTable.messages + 1 },
        ) {
            it[StrangerMessageTable.owner] = owner
            it[day] = today
            it[messages] = 1
        }
        return StrangerMessageTable.select(StrangerMessageTable.messages)
            .where { (StrangerMessageTable.owner eq owner) and (StrangerMessageTable.day greater today.minusDays(PERIOD_DAYS)) }
            .sumOf { it[StrangerMessageTable.messages] } <= MAX_IN_PERIOD
    }

    fun removeOld(now: Instant) {
        val oldest = now.day().minusDays(PERIOD_DAYS)
        StrangerMessageTable.deleteWhere { day lessEq oldest }
    }

    private fun Instant.day(): LocalDate = toJavaInstant().atOffset(ZoneOffset.UTC).toLocalDate()
}
