package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.CoverCrop
import io.github.mr3zee.artlibrary.domain.CoverCrops
import io.github.mr3zee.artlibrary.domain.FrontCrop
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GameCopy
import io.github.mr3zee.artlibrary.domain.GameEdition
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.Holding
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.OwnPlatform
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.collection.CrossedOutKind
import io.github.mr3zee.artlibrary.library.account.AccountRole
import io.github.mr3zee.artlibrary.library.account.RegistrationMode
import io.github.mr3zee.artlibrary.library.collection.DeliveryLineState
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit
import kotlin.time.Clock
import kotlin.time.Instant
import kotlin.time.toJavaInstant
import kotlin.time.toKotlinInstant
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.Column
import org.jetbrains.exposed.v1.core.Expression
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.vendors.ForUpdateOption
import org.jetbrains.exposed.v1.javatime.timestampWithTimeZone
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll

// The migrations in `db/library` create the tables and their constraints.

internal object AccountTable : Table("account") {
    val id = uuid("id")
    val userName = text("user_name")
    val displayName = text("display_name")
    val passwordHash = text("password_hash")
    val role = enumerationByName<AccountRole>("role", 20)
    val createdAt = timestampWithTimeZone("created_at")
    val showRatings = bool("show_ratings").databaseGenerated()
    val showDates = bool("show_dates").databaseGenerated()
    val showReviews = bool("show_reviews").databaseGenerated()
    val showWishlist = bool("show_wishlist").databaseGenerated()
    val showProgress = bool("show_progress").databaseGenerated()
    val sharingReviewed = bool("sharing_reviewed").databaseGenerated()
    val friendsLetter = bool("friends_letter").databaseGenerated()
    val isOff = bool("is_off").databaseGenerated()
    val passwordLinkUsedAt = timestampWithTimeZone("password_link_used_at").nullable()
    val lastPasswordLinkUseAt = timestampWithTimeZone("last_password_link_use_at").nullable()
    val accountsSeenAt = timestampWithTimeZone("accounts_seen_at").nullable()
}

/** One row, see [io.github.mr3zee.artlibrary.library.account.storeFirstRegistrationMode]. */
internal object InstanceSettingsTable : Table("instance_settings") {
    val registrationMode = enumerationByName<RegistrationMode>("registration_mode", 20)
}

internal object SessionTable : Table("session") {
    val tokenHash = binary("token_hash")
    val accountId = uuid("account_id")
    val expiresAt = timestampWithTimeZone("expires_at")
}

/** Only the owner sees the rows. The package `library.sharing` must not use them. */
internal object OpenedLetterTable : Table("opened_letter") {
    val accountId = uuid("account_id")
    val letterId = text("letter_id")
    val openedAt = timestampWithTimeZone("opened_at")
}

internal object InviteTable : Table("invite") {
    /** The database makes it. */
    val id = uuid("id").databaseGenerated()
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

/** The wings that the accounts opened. `AccountWings` uses it. */
internal object WingStateTable : Table("wing_state") {
    val accountId = uuid("account_id")
    val wing = enumerationByName<Wing>("wing", 10)
    val position = integer("position")
    val revision = long("revision").databaseGenerated()
    val sharingCounter = long("sharing_counter").databaseGenerated()
    val isShared = bool("is_shared").databaseGenerated()
}

/** A table with the entities of one wing. */
internal abstract class WingTable(name: String) : Table(name) {
    val id = uuid("id")
    val accountId = uuid("account_id")
    val wing = enumerationByName<Wing>("wing", 10)

    fun isIn(accountId: Uuid, wing: Wing): Op<Boolean> = (this.accountId eq accountId) and (this.wing eq wing)

    /** The wing of an entity of the account, or `null` when the account doesn't have the entity. */
    fun wingOf(accountId: Uuid, id: Uuid): Wing? =
        select(wing).where { (this@WingTable.accountId eq accountId) and (this@WingTable.id eq id) }.singleOrNull()?.get(wing)
}

internal object ShelfTable : WingTable("shelf") {
    val name = text("name")
    val position = integer("position")
}

internal object CustomStatusTable : WingTable("custom_status") {
    val name = text("name")
    val color = text("color")
    val sequence = long("sequence").databaseGenerated()
}

internal object ItemTable : WingTable("item") {
    val kind = enumerationByName<ItemKind>("kind", 10)

    /** The ID in the catalog. The kind tells of what. */
    val recordId = uuid("record_id")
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

    /** `null`: the item stands, or it is face-out. */
    val stackId = uuid("stack_id").nullable()
    val faceOut = bool("face_out").databaseGenerated()

    /** The tray of the reading wheel. Only for an item on the wishlist, and then always. */
    val tray = integer("tray").nullable()

    /** Only for a game: the edition whose case is on the shelf. */
    val edition = GameCopyColumns(this, platform = "edition_platform", case = "edition_case", prefix = "edition_")

    /** The total that the user wrote. */
    val totalMinutes = integer("total_minutes").nullable()

    /** The key of the picture that the parts are for. `null`: the item has no part. */
    val cropsCoverKey = text("crops_cover_key").nullable()

    /** The left edge, the upper edge, and the height. */
    val standingCrop = array<Short>("standing_crop").nullable()
    val lyingCrop = array<Short>("lying_crop").nullable()
    val posterCrop = array<Short>("poster_crop").nullable()

    /** The middle from the left and from the top, and the size. */
    val frontCrop = array<Short>("front_crop").nullable()

    /** The constraints `item_edition`, `item_total_minutes`, `item_poster_crop`, and `item_front_crop` reject a value for a book. */
    val notForBooks: List<Column<*>> = edition.all + totalMinutes + posterCrop + frontCrop
}

/** The columns of a copy of a game. Two tables have them. */
internal class GameCopyColumns(table: Table, platform: String, case: String, prefix: String) {
    val platform: Column<GamePlatform?> = with(table) { enumerationByName<GamePlatform>(platform, 30).nullable() }
    val case: Column<GameCase?> = with(table) { enumerationByName<GameCase>(case, 30).nullable() }
    val store: Column<GameStore?> = with(table) { enumerationByName<GameStore>("${prefix}store", 30).nullable() }
    val ownName: Column<String?> = with(table) { text("${prefix}own_name").nullable() }
    val ownCode: Column<String?> = with(table) { text("${prefix}own_code").nullable() }
    val all: List<Column<*>> get() = listOf(platform, case, store, ownName, ownCode)

    /** Returns `null` for a row without a copy, and for a query without these columns. */
    fun copyOf(row: ResultRow): GameCopy? = row.getOrNull(platform)?.let { platform ->
        val own = row[ownCode]?.let { OwnPlatform(checkNotNull(row[ownName]), it) }
        GameCopy(GameEdition(platform, checkNotNull(row[case]), own), row[store])
    }
}

/** The query for the books has no column for the poster and for the front. */
internal fun ResultRow.toCoverCrops(): CoverCrops? = this[ItemTable.cropsCoverKey]?.let { key ->
    CoverCrops(
        key,
        standing = this[ItemTable.standingCrop]?.toCrop(),
        lying = this[ItemTable.lyingCrop]?.toCrop(),
        poster = getOrNull(ItemTable.posterCrop)?.toCrop(),
        front = getOrNull(ItemTable.frontCrop)?.let { (middleX, middleY, size) -> FrontCrop(middleX.toInt(), middleY.toInt(), size.toInt()) },
    )
}

private fun List<Short>.toCrop() = CoverCrop(left = this[0].toInt(), top = this[1].toInt(), height = this[2].toInt())

/** The copies that the user owns. */
internal object HoldingTable : Table("holding") {
    val itemId = uuid("item_id")
    val kind = enumerationByName<ItemKind>("kind", 10)
    val position = integer("position")
    val medium = enumerationByName<VideoMedium>("medium", 20).nullable()
    val game = GameCopyColumns(this, platform = "platform", case = "case_family", prefix = "")

    fun holdingOf(row: ResultRow): Holding = row[medium]?.let(Holding::Video) ?: Holding.Game(checkNotNull(game.copyOf(row)))
}

/** What the user saw of a season, and its rating and review without an end. */
internal object SeasonProgressTable : Table("season_progress") {
    val itemId = uuid("item_id")
    val season = integer("season")
    val episodes = integer("episodes")
    val opinionRatingQuarters = short("opinion_rating_quarters").nullable()
    val opinionReview = text("opinion_review").nullable()
}

/** The labels of the deleted shelves. An own table, so that no query for friends can select one by accident. The package `library.sharing` must not use it. */
internal object OldShelfTable : WingTable("old_shelf") {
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
internal object CutStatusTable : WingTable("cut_status") {
    val name = text("name")
    val color = text("color")
    val statusSequence = long("status_sequence")
    val sequence = long("sequence").databaseGenerated()
}

internal object CutStatusItemTable : Table("cut_status_item") {
    val itemId = uuid("item_id")
    val cutStatusId = uuid("cut_status_id")
}

/** The lists of new things that wait. An own table for the same reason as [OldShelfTable]. */
internal object DeliveryTable : WingTable("delivery") {
    val key = text("key")
    val turn = long("turn")
    val ready = bool("ready").databaseGenerated()
    val createdAt = timestampWithTimeZone("created_at")
}

internal object DeliveryLineTable : Table("delivery_line") {
    val id = uuid("id")
    val deliveryId = uuid("delivery_id")
    val position = integer("position")
    val text = text("text")
    val state = enumerationByName<DeliveryLineState>("state", 20)
    val kind = enumerationByName<ItemKind>("kind", 10).nullable()
    val recordId = uuid("record_id").nullable()
    val itemId = uuid("item_id").nullable()
}

/** An own table, so that no query for friends can select the notes by accident. The package `library.sharing` must not use it. */
internal object PrivateNotesTable : Table("private_notes") {
    val itemId = uuid("item_id")
    val kind = enumerationByName<ItemKind>("kind", 10)

    /** `null`: the notes of the item. */
    val season = integer("season").nullable()
    val text = text("text")
}

/**
 * An own table, so that no query for friends can select a crossed-out line by accident (P-125). The package `library.sharing` must not use it. A row
 * never changes.
 */
internal object CrossedOutLineTable : Table("crossed_out_line") {
    val id = uuid("id")
    val itemId = uuid("item_id")
    val itemKind = enumerationByName<ItemKind>("item_kind", 10)
    val kind = enumerationByName<CrossedOutKind>("kind", 10)

    /** `null`: a line of the complete work. */
    val season = integer("season").nullable()
    val date = text("date").nullable()
    val ratingQuarters = short("rating_quarters").nullable()
    val text = text("text").nullable()
    val venue = enumerationByName<Venue>("venue", 10).nullable()
    val extent = enumerationByName<PlayExtent>("extent", 10).nullable()
    val minutes = integer("minutes").nullable()
    val experienceSequence = long("experience_sequence").nullable()
    val sequence = long("sequence").databaseGenerated()

    /** The constraint `crossed_out_line_facts_of_kind` rejects a value for a book, and the kind is the one of the item. */
    val notForBooks: List<Column<*>> = listOf(itemKind, season, venue, extent, minutes)

    /** The crossed-out experiences in the order of the card, then the opinions and the notes. For equal places, the line that was crossed out last is first. */
    val inCardOrder: Array<Pair<Expression<*>, SortOrder>> =
        arrayOf(date to SortOrder.DESC_NULLS_LAST, experienceSequence to SortOrder.DESC_NULLS_LAST, sequence to SortOrder.DESC)
}

/** The reads, the watches, and the plays. */
internal object ExperienceTable : Table("experience") {
    val id = uuid("id")
    val itemId = uuid("item_id")
    val kind = enumerationByName<ItemKind>("kind", 10)

    /** `null`: the complete work. */
    val season = integer("season").nullable()
    val date = text("date").nullable()
    val ratingQuarters = short("rating_quarters").nullable()
    val review = text("review").nullable()
    val venue = enumerationByName<Venue>("venue", 10).nullable()
    val extent = enumerationByName<PlayExtent>("extent", 10).nullable()
    val minutes = integer("minutes").nullable()
    val sequence = long("sequence").databaseGenerated()

    /** The constraint `experience_facts_of_kind` rejects a value for a book, and the kind is the one of the item. */
    val notForBooks: List<Column<*>> = listOf(kind, season, venue, extent, minutes)

    /** The order of the experiences of one item. All queries use it. Postgres has null first in a descending order without `NULLS LAST`. */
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
 * Finds an account and locks its row until the end of the transaction. All changes of the library, in each wing, and of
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
