package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.federation.friends.FriendshipState
import io.github.mr3zee.artlibrary.federation.friends.VisitMark
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import io.github.mr3zee.artlibrary.federation.instance.OwnKeyState
import io.github.mr3zee.artlibrary.federation.instance.RuleList
import io.github.mr3zee.artlibrary.federation.peers.PeerError
import io.github.mr3zee.artlibrary.federation.remote.InboxKind
import io.github.mr3zee.artlibrary.federation.remote.OutboxKind
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit
import kotlin.time.Clock
import kotlin.time.Instant
import kotlin.time.toJavaInstant
import kotlin.time.toKotlinInstant
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.javatime.date
import org.jetbrains.exposed.v1.javatime.timestampWithTimeZone

// The migrations in `db/federation` create the tables and their constraints.

internal object InstanceTable : Table("instance") {
    val domain = text("domain").nullable()
    val mode = enumerationByName<FederationMode>("mode", 20)
    val endpoint = text("endpoint").nullable()
    val endpointsVersion = long("endpoints_version")
}

internal object InstanceKeyTable : Table("instance_key") {
    val position = long("position").databaseGenerated()
    val publicKey = binary("public_key")
    val signature = binary("signature").nullable()
    val state = enumerationByName<OwnKeyState>("state", 20)
    val isSaved = bool("is_saved").databaseGenerated()
    val currentAt = timestampWithTimeZone("current_at").databaseGenerated()
}

/** The own keys that ended for good, also after `new-identity` and `accept-key`. */
internal object ReplacedKeyTable : Table("replaced_key") {
    val publicKey = binary("public_key")
}

internal object PeerTable : Table("peer") {
    val domain = text("domain")
    val pinnedKey = binary("pinned_key").nullable()
    val olderKeys = binary("older_keys")
    val offeredKey = binary("offered_key").nullable()
    val offeredOlderKeys = binary("offered_older_keys").nullable()
    val currentKeyAt = timestampWithTimeZone("current_key_at").nullable()
    val candidateKey = binary("candidate_key").nullable()
    val candidateChecks = integer("candidate_checks")
    val candidateCheckAt = timestampWithTimeZone("candidate_check_at").nullable()
    val endpoints = text("endpoints")
    val endpointsVersion = long("endpoints_version").nullable()
    val offeredEndpoints = text("offered_endpoints")
    val offeredEndpointsVersion = long("offered_endpoints_version").nullable()
    val endpointChecks = integer("endpoint_checks").nullable()
    val features = text("features").nullable()
    val featuresAt = timestampWithTimeZone("features_at").nullable()
    val loadedAt = timestampWithTimeZone("loaded_at").nullable()
    val loadAt = timestampWithTimeZone("load_at")
    val loadFailures = integer("load_failures")
    val callFailures = integer("call_failures")
    val callAt = timestampWithTimeZone("call_at").nullable()
    val isReachable = bool("is_reachable").nullable()
    val lastError = enumerationByName<PeerError>("last_error", 40).nullable()
    val lastErrorSince = date("last_error_since").nullable()
    val lastErrorDay = date("last_error_day").nullable()
    val receivedAt = timestampWithTimeZone("received_at").nullable()

    override val primaryKey = PrimaryKey(domain)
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

internal object DeletedAccountTable : Table("deleted_account") {
    val accountId = uuid("account_id")
    val deletedAt = timestampWithTimeZone("deleted_at")

    override val primaryKey = PrimaryKey(accountId)
}

internal object FriendshipTable : Table("friendship") {
    val id = uuid("id")
    val friendshipId = uuid("friendship_id")
    val accountId = uuid("account_id")
    val friendUserName = text("friend_user_name")
    val friendDomain = text("friend_domain").nullable()
    val friendAccountId = uuid("friend_account_id").nullable()
    val displayName = text("display_name").nullable()
    val supersededId = uuid("superseded_id").nullable()
    val friendKey = binary("friend_key").nullable()
    val isWaiting = bool("is_waiting")
    val mark = enumerationByName<VisitMark>("mark", 20).nullable()
    val state = enumerationByName<FriendshipState>("state", 20)
    val isOwnRequest = bool("is_own_request")
    val isCanceled = bool("is_canceled")
    val startedAt = timestampWithTimeZone("started_at")
    val expiresAt = timestampWithTimeZone("expires_at").nullable()
    val endedAt = timestampWithTimeZone("ended_at").nullable()
    val hasInvalidInvite = bool("has_invalid_invite")
    val sequence = long("sequence").databaseGenerated()

    override val primaryKey = PrimaryKey(id)
}

internal object SeenRequestTable : Table("seen_request") {
    val accountId = uuid("account_id")
    val friendDomain = text("friend_domain")
    val friendUserName = text("friend_user_name")
    val friendshipId = uuid("friendship_id")
    val seenAt = timestampWithTimeZone("seen_at")
}

internal object InboxTable : Table("inbox") {
    val id = long("id").databaseGenerated()
    val domain = text("domain")
    val owner = text("owner")
    val senderUserName = text("sender_user_name")
    val recipientUserName = text("recipient_user_name")
    val kind = enumerationByName<InboxKind>("kind", 20)
    val friendshipId = uuid("friendship_id")
    val displayName = text("display_name").nullable()
    val inviteProof = binary("invite_proof").nullable()
    val key = binary("key")
    val receivedAt = timestampWithTimeZone("received_at")
    val failures = integer("failures").databaseGenerated()
}

internal object StrangerMessageTable : Table("stranger_message") {
    val owner = text("owner")
    val day = date("day")
    val messages = integer("messages")

    override val primaryKey = PrimaryKey(owner, day)
}

internal object OutboxTable : Table("outbox") {
    val id = long("id").databaseGenerated()
    val recordId = uuid("record_id")
    val accountId = uuid("account_id")
    val friendUserName = text("friend_user_name")
    val friendDomain = text("friend_domain")
    val kind = enumerationByName<OutboxKind>("kind", 20)
    val friendshipId = uuid("friendship_id")
    val supersededId = uuid("superseded_id").nullable()
    val inviteProof = binary("invite_proof").nullable()
    val inviteKeyId = text("invite_key_id").nullable()
    val linkMissedAt = timestampWithTimeZone("link_missed_at").nullable()
    val isTried = bool("is_tried").databaseGenerated()
    val nextTryAt = timestampWithTimeZone("next_try_at")
    val failures = integer("failures").databaseGenerated()
    val expiresAt = timestampWithTimeZone("expires_at")
    val senderUserName = text("sender_user_name").nullable()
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
    val id = uuid("id")
    val key = binary("key").nullable()
    val accountId = uuid("account_id")
    val createdAt = timestampWithTimeZone("created_at")
    val expiresAt = timestampWithTimeZone("expires_at")
    val hint = text("hint").nullable()
    val usedAt = timestampWithTimeZone("used_at").nullable()
    val sequence = long("sequence").databaseGenerated()
}

/** Returns `null` for a text that isn't a UUID. No entity has such an ID. */
internal fun parseId(text: String): Uuid? = Uuid.parseHexDashOrNull(text)

/** The current time with the precision of Postgres, so that a stored time and a returned time are equal. */
internal fun Clock.nowInMicros(): Instant = now().toJavaInstant().truncatedTo(ChronoUnit.MICROS).toKotlinInstant()

internal fun Instant.toSql(): OffsetDateTime = toJavaInstant().atOffset(ZoneOffset.UTC)

internal fun OffsetDateTime.toKotlin(): Instant = toInstant().toKotlinInstant()
