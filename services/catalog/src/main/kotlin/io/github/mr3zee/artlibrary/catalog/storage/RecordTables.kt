package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.core.java.javaUUID
import org.jetbrains.exposed.v1.javatime.timestampWithTimeZone

/** The films, the series, and the games. */
internal object Records : Table("record") {
    val id = javaUUID("id")
    val createdOrder = long("created_order").databaseGenerated()
    val createdAt = timestampWithTimeZone("created_at")
    val updatedAt = timestampWithTimeZone("updated_at")
    val kind = enumerationByName<ItemKind>("kind", 20)
    val recordSource = text("source")
    val sourceKey = text("source_key")
    val createdByAccountId = text("created_by_account_id").nullable()
    val originalTitle = text("original_title").nullable()
    val originalLanguage = text("original_language").nullable()
    val year = integer("year").nullable()
    val runtimeMinutes = integer("runtime_minutes").nullable()
    val coverKey = text("cover_key").references(Covers.key).nullable()
    val searchText = text("search_text")

    /** The value of [recordSource] for a manual record. */
    const val MANUAL = "MANUAL"
}

internal object RecordTitles : Table("record_title") {
    val recordId = javaUUID("record_id").references(Records.id)
    val language = text("language")
    val title = text("title")
    val sortTitle = text("sort_title")
}

internal enum class CreditRole { DIRECTOR, CREATOR, DEVELOPER, PUBLISHER }

internal object RecordCredits : Table("record_credit") {
    val recordId = javaUUID("record_id").references(Records.id)
    val kind = enumerationByName<ItemKind>("kind", 20)
    val role = enumerationByName<CreditRole>("role", 20)
    val position = integer("position")
    val name = text("name")
}

internal object RecordIdentifiers : Table("record_identifier") {
    val recordId = javaUUID("record_id").references(Records.id)
    val keySource = text("source")
    val key = text("key")
}

internal object Seasons : Table("season") {
    val recordId = javaUUID("record_id").references(Records.id)
    val number = integer("number")
    val name = text("name").nullable()
    val episodes = integer("episodes").nullable()
    val year = integer("year").nullable()
}

internal object GameEditions : Table("game_edition") {
    val recordId = javaUUID("record_id").references(Records.id)
    val position = integer("position")
    val platform = enumerationByName<GamePlatform>("platform", 40)
    val caseFamily = enumerationByName<GameCase>("case_family", 40)
    val ownName = text("own_name").nullable()
    val ownCode = text("own_code").nullable()
}

internal object GameParts : Table("game_part") {
    val recordId = javaUUID("record_id").references(Records.id)
    val position = integer("position")
    val partKind = enumerationByName<GamePartKind>("part_kind", 20)
    val name = text("name")
}
