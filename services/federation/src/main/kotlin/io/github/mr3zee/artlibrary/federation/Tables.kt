package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.federation.friends.FriendshipState
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import io.github.mr3zee.artlibrary.federation.instance.RuleList
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit
import kotlin.time.Clock
import kotlin.time.Instant
import kotlin.time.toJavaInstant
import kotlin.time.toKotlinInstant
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.javatime.timestampWithTimeZone

// The migrations in `db/federation` create the tables and their constraints.

internal object InstanceTable : Table("instance") {
    val domain = text("domain").nullable()
    val mode = enumerationByName<FederationMode>("mode", 20)
}

internal object PeerRuleTable : Table("peer_rule") {
    val id = uuid("id")
    val list = enumerationByName<RuleList>("list", 20)
    val pattern = text("pattern")
    val sequence = long("sequence").databaseGenerated()
}

internal object AccountRuleTable : Table("account_rule") {
    val accountId = uuid("account_id")
}

internal object FriendshipTable : Table("friendship") {
    val id = uuid("id")
    val friendshipId = uuid("friendship_id")
    val accountId = uuid("account_id")
    val friendUserName = text("friend_user_name")
    val friendDomain = text("friend_domain").nullable()
    val friendAccountId = uuid("friend_account_id").nullable()
    val displayName = text("display_name").nullable()
    val state = enumerationByName<FriendshipState>("state", 20)
    val isOwnRequest = bool("is_own_request")
    val isCanceled = bool("is_canceled")
    val startedAt = timestampWithTimeZone("started_at")
    val expiresAt = timestampWithTimeZone("expires_at").nullable()
    val endedAt = timestampWithTimeZone("ended_at").nullable()
    val sequence = long("sequence").databaseGenerated()

    override val primaryKey = PrimaryKey(id)
}

internal object LetterTable : Table("letter") {
    val id = uuid("id")
    val accountId = uuid("account_id")
    val kind = text("kind")
    val friendUserName = text("friend_user_name")
    val friendDomain = text("friend_domain").nullable()
    val displayName = text("display_name")
    val receivedAt = timestampWithTimeZone("received_at")
    val sequence = long("sequence").databaseGenerated()
}

internal object UserBlockTable : Table("user_block") {
    val id = uuid("id")
    val accountId = uuid("account_id")
    val userName = text("user_name").nullable()
    val domain = text("domain").nullable()
    val sequence = long("sequence").databaseGenerated()
}

internal object FriendInviteTable : Table("friend_invite") {
    val key = binary("key")
    val accountId = uuid("account_id")
    val expiresAt = timestampWithTimeZone("expires_at")
}

/** Returns `null` for a text that isn't a UUID. No entity has such an ID. */
internal fun parseId(text: String): Uuid? = Uuid.parseHexDashOrNull(text)

/** The current time with the precision of Postgres, so that a stored time and a returned time are equal. */
internal fun Clock.nowInMicros(): Instant = now().toJavaInstant().truncatedTo(ChronoUnit.MICROS).toKotlinInstant()

internal fun Instant.toSql(): OffsetDateTime = toJavaInstant().atOffset(ZoneOffset.UTC)

internal fun OffsetDateTime.toKotlin(): Instant = toInstant().toKotlinInstant()
