package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.catalog.encode
import io.github.mr3zee.artlibrary.catalog.stripes
import io.github.mr3zee.artlibrary.client.suite.fillAccount
import io.github.mr3zee.artlibrary.client.suite.registerReader
import java.awt.Color
import java.io.ByteArrayOutputStream
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Each column of the three databases with the data of a reader is in the export, or [leftOut] has the reason. A migration that adds a column makes this test
 * fail until somebody decides.
 */
class ExportCompletenessTest {
    /** The columns whose values are in the JSON files. */
    private val exported = mapOf(
        "library.account" to "user_name display_name show_ratings show_dates show_reviews show_wishlist show_progress",
        "library.wing_state" to "wing is_shared",
        "library.shelf" to "id wing name",
        "library.custom_status" to "id wing name color",
        "library.item" to "id wing kind record_id shelf_id built_in_status custom_status_id format added_at hidden opinion_rating_quarters " +
            "opinion_review crated_from_shelf_id crated_from_position stack_id face_out edition_platform edition_case edition_store edition_own_name " +
            "edition_own_code total_minutes crops_cover_key standing_crop lying_crop poster_crop front_crop tray",
        "library.holding" to "item_id kind medium platform case_family store own_name own_code",
        "library.season_progress" to "item_id kind season episodes opinion_rating_quarters opinion_review",
        "library.old_shelf" to "id wing name position",
        "library.old_shelf_item" to "item_id",
        "library.cut_status" to "id wing name color",
        "library.cut_status_item" to "item_id cut_status_id",
        "library.delivery" to "created_at",
        "library.delivery_line" to "text state kind record_id",
        "library.private_notes" to "item_id kind season text",
        "library.crossed_out_line" to "item_id item_kind kind season date rating_quarters text venue extent minutes",
        "library.experience" to "item_id kind season date rating_quarters review venue extent minutes",
        "catalog.edition" to "id isbn13 title subtitle authors publisher publish_date page_count height_mm width_mm thickness_mm language",
        "catalog.record" to "id kind original_title original_language year runtime_minutes",
        "catalog.record_title" to "record_id title",
        "catalog.record_credit" to "record_id kind name",
        "catalog.season" to "record_id number name episodes year",
        "catalog.game_edition" to "record_id platform case_family own_name own_code",
        "catalog.game_part" to "record_id part_kind name",
        "catalog.cover" to "width height dominant_colors",
        "sync.source" to "kind",
        "sync.run" to "started_at ended_at result is_encoding_guess",
        "sync.run_skipped_row" to "row_number problem",
        "sync.entry" to "source_key state",
        "sync.entry_facts" to "title authors publisher pages year original_year binding isbn13 place status status_group format opinion_rating_quarters " +
            "opinion_review private_notes read_count marks original_isbn10 original_isbn13 original_stars original_date_read original_shelf",
        "sync.entry_read" to "date rating_quarters review",
        "sync.entry_shelf" to "name place_on_shelf",
    ).flatMap { (table, columns) -> columns.split(' ').map { "$table.$it" } }.toSet()

    /** A table or a column that isn't in the JSON files, and why. */
    private val leftOut = mapOf(
        "library.account.id" to "it has a meaning only on this instance",
        "library.account.password_hash" to "a secret",
        "library.account.role" to "the administrator of this instance isn't one of another instance",
        "library.account.accounts_seen_at" to "the time of the administrator's last look into the ledger of this instance. It isn't their content",
        "library.account.created_at" to "a fact of the instance. The reader didn't enter it",
        "library.account.sharing_reviewed" to "on another instance the reader looks at the switches again",
        "library.account.friends_letter" to "a hint of the app",
        "library.account.is_off" to "a decision of the administrator",
        "library.account.password_link_used_at" to "a warning for this instance",
        "library.account.last_password_link_use_at" to "a warning for this instance",
        "library.session" to "secrets",
        "library.opened_letter" to "a hint of the app",
        "library.invite" to "secrets",
        "library.password_link" to "secrets",
        "library.account_deletion" to "work of the service",
        "library.reserved_user_name" to "names of other people",
        "library.instance_settings" to "a decision of the administrator about the instance",
        "library.wing_state.account_id" to "all rows of the export have one owner",
        "library.wing_state.position" to "the order of the list has it",
        "library.wing_state.revision" to "for the synchronization",
        "library.wing_state.sharing_counter" to "for the synchronization",
        "library.shelf.account_id" to "all rows of the export have one owner",
        "library.shelf.position" to "the order of the list has it",
        "library.custom_status.account_id" to "all rows of the export have one owner",
        "library.custom_status.sequence" to "the order of the list has it",
        "library.item.account_id" to "all rows of the export have one owner",
        "library.item.position" to "the order of the list has it",
        "library.item.hand_position" to "the order of the list handOrder has it",
        "library.item.crated" to "the list crate has it",
        "library.holding.position" to "the order of the list has it",
        "library.old_shelf.account_id" to "all rows of the export have one owner",
        "library.old_shelf.sequence" to "the order of the list has it",
        "library.old_shelf_item.old_shelf_id" to "the list of the shelf has the item",
        "library.old_shelf_item.position" to "the order of the list has it",
        "library.cut_status.account_id" to "all rows of the export have one owner",
        "library.cut_status.status_sequence" to "the place among the own statuses. It comes back at the end of the list",
        "library.cut_status.sequence" to "the order of the list has it",
        "library.delivery.id" to "nothing else in the archive names a delivery",
        "library.delivery.account_id" to "all rows of the export have one owner",
        "library.delivery.wing" to "the file of the room has it",
        "library.delivery.key" to "work of the app",
        "library.delivery.turn" to "the order of the list has it",
        "library.delivery.ready" to "it is only for the search. The state of each line is in the archive",
        "library.delivery_line.id" to "nothing else in the archive names a line",
        "library.delivery_line.delivery_id" to "the delivery has the line in its list",
        "library.delivery_line.position" to "the order of the list has it",
        "library.delivery_line.item_id" to "it is only for the way back, which ends when the trolley leaves. The archive has the item",
        "library.crossed_out_line.id" to "nothing else in the archive names a line",
        "library.crossed_out_line.experience_sequence" to "linesAbove has the place",
        "library.crossed_out_line.sequence" to "the order of the list has it",
        "library.experience.id" to "nothing else in the archive names a line",
        "library.experience.sequence" to "the order of the list has it",
        "catalog.edition.created_order" to "the reader didn't enter it",
        "catalog.edition.created_at" to "the reader didn't enter it",
        "catalog.edition.work_id" to "the catalog makes it",
        "catalog.edition.source" to "typedByHand has it",
        "catalog.edition.source_key" to "the catalog makes it for a typed book. Another test looks at the key of a source",
        "catalog.edition.created_by_account_id" to "all rows of the export have one owner",
        "catalog.edition.cover_key" to "the name of the picture has it",
        "catalog.edition.source_cover_url" to "data of a source",
        "catalog.edition_isbn" to "the same number as in the edition",
        "catalog.edition_alias" to "work of the service",
        "catalog.work" to "the catalog makes it of the edition",
        "catalog.isbn_batch" to "work of the service. The books of it are in the library",
        "catalog.isbn_batch_item" to "work of the service. The books of it are in the library",
        "catalog.cover_download" to "work of the service",
        "catalog.cover_upload" to "it decides which pictures are in the archive",
        "catalog.cover.key" to "the name of the picture has it",
        "catalog.cover.created_at" to "the reader didn't enter it",
        "catalog.cover.content_type" to "the name of the picture has it",
        "catalog.deleted_account" to "other accounts",
        "catalog.record.created_order" to "the reader didn't enter it",
        "catalog.record.created_at" to "the reader didn't enter it",
        "catalog.record.updated_at" to "the reader didn't enter it",
        "catalog.record.source" to "typedByHand has it",
        "catalog.record.source_key" to "the catalog makes it for a typed record. Another test looks at the key of a source",
        "catalog.record.created_by_account_id" to "all rows of the export have one owner",
        "catalog.record.cover_key" to "the name of the picture has it",
        "catalog.record.source_cover_url" to "data of a source",
        "catalog.record.search_text" to "the catalog makes it of the title",
        "catalog.record_title.language" to "a typed record has one title",
        "catalog.record_title.sort_title" to "the catalog makes it of the title",
        "catalog.record_credit.role" to "the kind of the record and the name of the list have it",
        "catalog.record_credit.position" to "the order of the list has it",
        "catalog.record_identifier" to "a typed record has none. Another test looks at the keys of a source",
        "catalog.season.kind" to "the record has it",
        "catalog.game_edition.kind" to "the record has it",
        "catalog.game_part.kind" to "the record has it",
        "catalog.game_edition.position" to "the order of the list has it",
        "catalog.game_part.position" to "the order of the list has it",
        "catalog.flyway_schema_history" to "the version of the database",
        "sync.source.id" to "nothing else in the archive names a source",
        "sync.source.account_id" to "all rows of the export have one owner",
        "sync.run.id" to "nothing else in the archive names a run",
        "sync.run.source_id" to "the run has the name of the source",
        "sync.run.sequence" to "the order of the list has it",
        "sync.run.file_hash" to "work of the service: it finds the same file again",
        "sync.run_skipped_row.run_id" to "the list of the run has the row",
        "sync.run_skipped_row.position" to "the order of the list has it",
        "sync.run_entry" to "work of the service. The run has the numbers of new, changed, and equal books",
        "sync.entry.id" to "nothing else in the archive names a book of an import",
        "sync.entry.source_id" to "the book has the name of the source",
        "sync.entry.sequence" to "the order of the list has it",
        "sync.entry.load_key" to "work of the service",
        "sync.entry.delivery_id" to "nothing else in the archive names a delivery",
        "sync.entry.line_id" to "nothing else in the archive names a line",
        "sync.entry_facts.entry_id" to "the book has the values",
        "sync.entry_facts.is_new" to "the names facts and newFacts have it",
        "sync.entry_read.entry_id" to "the book has the read in its list",
        "sync.entry_read.is_new" to "the names facts and newFacts have it",
        "sync.entry_read.position" to "the order of the list has it",
        "sync.entry_read.source_key" to "the date of the source is in the original values",
        "sync.entry_shelf.entry_id" to "the book has the shelf in its list",
        "sync.entry_shelf.is_new" to "the names facts and newFacts have it",
        "sync.entry_shelf.position" to "the order of the list has it",
        "sync.deleted_account" to "other accounts",
        "sync.flyway_schema_history" to "the version of the database",
        "library.flyway_schema_history" to "the version of the database",
    )

    /** Values with another name in the archive. */
    private val renamed = mapOf("EXPERIENCE" to "HISTORY", "OPINION" to "NOT_FINISHED", "NOTES" to "PRIVATE_NOTES")

    @Test
    fun eachColumnIsInTheExportOrHasAReason() = RealStack().use { stack ->
        val archive = runBlocking {
            val owner = stack.client()
            owner.registerReader("ann")
            owner.fillAccount(stripes(40, Color.RED to 30, Color.BLUE to 20).encode("png"))
            val account = stack.storedValues().getValue("library.account.id").single()
            ImportClient(stack, account).use { imports ->
                imports.import(
                    ImportClient.row("101", "Imported", MATILDA_ISBN, "A review", "A note"), ImportClient.openRow("102", "Not read", "An opinion"), ",No ID" + ",".repeat(19),
                )
            }
            val file = ByteArrayOutputStream()
            owner.export.export(ExportRequest(privateNotes = true)) { file.write(it) }
            file.toByteArray().unzip()
        }
        val inArchive = archive.filterKeys { it.endsWith(".json") }.values.flatMapTo(mutableSetOf()) { values(Json.parseToJsonElement(it.decodeToString())) }

        val stored = stack.storedValues()
        val hasReason = stored.keys.filter { it in leftOut || it.substringBeforeLast('.') in leftOut }.toSet()
        assertEquals(emptySet(), stored.keys - exported - hasReason, "Decide for these columns: in the export, or a reason in leftOut.")
        assertEquals(emptySet(), exported - stored.keys, "These columns don't exist.")
        assertEquals(emptySet(), exported intersect hasReason)
        val names = stored.keys + stored.keys.map { it.substringBeforeLast('.') }
        assertEquals(emptySet(), leftOut.keys - names, "These names don't exist.")

        for (column in exported) {
            assert(stored.getValue(column).isNotEmpty()) { "fillAccount has no value for $column." }
            val expected = stored.getValue(column).map { if (column == "library.crossed_out_line.kind") renamed[it] ?: it else it }
            assertEquals(emptyList(), expected - inArchive, "The export doesn't have these values of $column.")
        }
    }

    private fun values(json: JsonElement): List<String> = when (json) {
        JsonNull -> emptyList()
        is JsonPrimitive -> listOf(json.content)
        is JsonArray -> json.flatMap(::values)
        is JsonObject -> json.values.flatMap(::values)
    }
}
