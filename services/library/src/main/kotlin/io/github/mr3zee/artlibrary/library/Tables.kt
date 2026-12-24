package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.library.collection.CrossedOutKind
import io.github.mr3zee.artlibrary.library.account.AccountRole
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit
import kotlin.time.Clock
import kotlin.time.Instant
import kotlin.time.toJavaInstant
import kotlin.time.toKotlinInstant
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.Expression
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.vendors.ForUpdateOption
import org.jetbrains.exposed.v1.javatime.timestampWithTimeZone
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.selectAll

// The migrations in `db/library` create the tables and their constraints.

internal object AccountTable : Table("account") {
    val id = uuid("id")
    val userName = text("user_name")
    val displayName = text("display_name")
    val passwordHash = text("password_hash")
    val role = enumerationByName<AccountRole>("role", 20)
    val revision = long("revision").databaseGenerated()
    val createdAt = timestampWithTimeZone("created_at")
    val showRatings = bool("show_ratings").databaseGenerated()
    val showDates = bool("show_dates").databaseGenerated()
    val showReviews = bool("show_reviews").databaseGenerated()
    val showWishlist = bool("show_wishlist").databaseGenerated()
    val sharingReviewed = bool("sharing_reviewed").databaseGenerated()
    val sharingCounter = long("sharing_counter").databaseGenerated()
    val friendsLetter = bool("friends_letter").databaseGenerated()
    val isOff = bool("is_off").databaseGenerated()
    val passwordLinkUsedAt = timestampWithTimeZone("password_link_used_at").nullable()
    val lastPasswordLinkUseAt = timestampWithTimeZone("last_password_link_use_at").nullable()
}

internal object SessionTable : Table("session") {
    val tokenHash = binary("token_hash")
    val accountId = uuid("account_id")
    val expiresAt = timestampWithTimeZone("expires_at")
}

internal object InviteTable : Table("invite") {
    val codeHash = binary("code_hash")
    val expiresAt = timestampWithTimeZone("expires_at")
    val createdBy = uuid("created_by").nullable()
}

internal object PasswordLinkTable : Table("password_link") {
    val accountId = uuid("account_id")
    val codeHash = binary("code_hash")
    val expiresAt = timestampWithTimeZone("expires_at")

    override val primaryKey = PrimaryKey(accountId)
}

internal object AccountDeletionTable : Table("account_deletion") {
    val accountId = uuid("account_id")
    val userName = text("user_name")
    val sequence = long("sequence").databaseGenerated()
}

internal object ReservedUserNameTable : Table("reserved_user_name") {
    val nameHash = binary("name_hash")
}

internal object ShelfTable : Table("shelf") {
    val id = uuid("id")
    val accountId = uuid("account_id")
    val name = text("name")
    val position = integer("position")
}

internal object CustomStatusTable : Table("custom_status") {
    val id = uuid("id")
    val accountId = uuid("account_id")
    val name = text("name")
    val color = text("color")
    val sequence = long("sequence").databaseGenerated()
}

internal object ItemTable : Table("item") {
    val id = uuid("id")
    val accountId = uuid("account_id")
    val editionId = uuid("edition_id")
    val shelfId = uuid("shelf_id").nullable()
    val position = integer("position")
    val builtInStatus = enumerationByName<BuiltInStatus>("built_in_status", 20).nullable()
    val customStatusId = uuid("custom_status_id").nullable()
    val format = enumerationByName<BookFormat>("format", 20).nullable()
    val addedAt = timestampWithTimeZone("added_at")
    val hidden = bool("hidden").databaseGenerated()
    val opinionRatingQuarters = short("opinion_rating_quarters").nullable()
    val opinionReview = text("opinion_review").nullable()
    val crated = bool("crated").databaseGenerated()
    val cratedFromShelfId = uuid("crated_from_shelf_id").nullable()
    val cratedFromPosition = integer("crated_from_position").nullable()
    val handPosition = integer("hand_position").nullable()
}

/** The labels of the deleted shelves. An own table, so that no query for friends can select one by accident. The package `library.sharing` must not use it. */
internal object OldShelfTable : Table("old_shelf") {
    val id = uuid("id")
    val accountId = uuid("account_id")
    val name = text("name")
    val position = integer("position")
    val sequence = long("sequence").databaseGenerated()
}

internal object OldShelfItemTable : Table("old_shelf_item") {
    val oldShelfId = uuid("old_shelf_id")
    val itemId = uuid("item_id")
    val position = integer("position")
}

/** The deleted custom statuses. An own table for the same reason as [OldShelfTable]. */
internal object CutStatusTable : Table("cut_status") {
    val id = uuid("id")
    val accountId = uuid("account_id")
    val name = text("name")
    val color = text("color")
    val statusSequence = long("status_sequence")
    val sequence = long("sequence").databaseGenerated()
}

internal object CutStatusItemTable : Table("cut_status_item") {
    val itemId = uuid("item_id")
    val cutStatusId = uuid("cut_status_id")
}

/** An own table, so that no query for friends can select the notes by accident. The package `library.sharing` must not use it. */
internal object PrivateNotesTable : Table("private_notes") {
    val itemId = uuid("item_id")
    val text = text("text")
}

/**
 * An own table, so that no query for friends can select a crossed-out line by accident (P-125). The package `library.sharing` must not use it. A row
 * never changes.
 */
internal object CrossedOutLineTable : Table("crossed_out_line") {
    val id = uuid("id")
    val itemId = uuid("item_id")
    val kind = enumerationByName<CrossedOutKind>("kind", 10)
    val date = text("date").nullable()
    val ratingQuarters = short("rating_quarters").nullable()
    val text = text("text").nullable()
    val readSequence = long("read_sequence").nullable()
    val sequence = long("sequence").databaseGenerated()

    /** The crossed-out reads in the order of the card, then the opinions and the notes. For equal places, the line that was crossed out last is first. */
    val inCardOrder: Array<Pair<Expression<*>, SortOrder>> =
        arrayOf(date to SortOrder.DESC_NULLS_LAST, readSequence to SortOrder.DESC_NULLS_LAST, sequence to SortOrder.DESC)
}

internal object ReadTable : Table("read") {
    val id = uuid("id")
    val itemId = uuid("item_id")
    val date = text("date").nullable()
    val ratingQuarters = short("rating_quarters").nullable()
    val review = text("review").nullable()
    val sequence = long("sequence").databaseGenerated()

    /** The order of the reads of one item. All queries use it. Postgres has null first in a descending order without `NULLS LAST`. */
    val newestFirst: Array<Pair<Expression<*>, SortOrder>> =
        arrayOf(date to SortOrder.DESC_NULLS_LAST, sequence to SortOrder.DESC)
}

/** Reads data in one transaction. All queries of [block] see the data of the same moment, and they take no locks. */
internal suspend fun <T> ServiceDatabase.snapshot(block: JdbcTransaction.() -> T): T = query {
    exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
    block()
}

internal fun findAccount(id: String): ResultRow? =
    parseId(id)?.let { AccountTable.selectAll().where { AccountTable.id eq it }.singleOrNull() }

/**
 * Finds an account and locks its row until the end of the transaction. All changes of the library and of
 * the password of one account take this lock, so they run one after the other.
 */
internal fun lockAccount(id: Uuid?): ResultRow = id?.let(::lockAccountIfPresent) ?: accountNotFound()

/** [lockAccount] for a call that must not tell that the account is gone. */
internal fun lockAccountIfPresent(id: Uuid): ResultRow? =
    AccountTable.selectAll().where { AccountTable.id eq id }
        .forUpdate(ForUpdateOption.PostgreSQL.ForNoKeyUpdate)
        .singleOrNull()

internal fun accountNotFound(): Nothing = notFound("This account doesn't exist.")

/** Returns `null` for a text that isn't a UUID. No entity has such an ID. */
internal fun parseId(text: String): Uuid? = Uuid.parseHexDashOrNull(text)

/** The current time with the precision of Postgres, so that a stored time and a returned time are equal. */
internal fun Clock.nowInMicros(): Instant = now().toJavaInstant().truncatedTo(ChronoUnit.MICROS).toKotlinInstant()

internal fun Instant.toSql(): OffsetDateTime = toJavaInstant().atOffset(ZoneOffset.UTC)

internal fun OffsetDateTime.toKotlin(): Instant = toInstant().toKotlinInstant()
