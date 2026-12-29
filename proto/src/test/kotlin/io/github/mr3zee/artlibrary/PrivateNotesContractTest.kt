package io.github.mr3zee.artlibrary

import com.google.protobuf.DescriptorProtos.DescriptorProto
import com.google.protobuf.DescriptorProtos.FileDescriptorSet
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * No message that a friend, a visitor, another instance, or an administrator can get has a place for what only the owner sees: the private notes, the
 * crate, the labels of removed shelves, the cut statuses, the order by hand, and the deliveries.
 */
class PrivateNotesContractTest {
    private val files = FileDescriptorSet.parseFrom(File(System.getProperty("contract.descriptor")).readBytes()).fileList

    /** All messages by their full names, for example `.artlibrary.library.v1.Item`. */
    private val messages: Map<String, DescriptorProto> = buildMap {
        fun add(prefix: String, message: DescriptorProto) {
            put("$prefix.${message.name}", message)
            for (nested in message.nestedTypeList) add("$prefix.${message.name}", nested)
        }
        for (file in files) for (message in file.messageTypeList) add(".${file.`package`}", message)
    }

    private val ownerOnly = Regex("private|note|crate|crossed|old_shel|cut_status|hand_item|deliver", RegexOption.IGNORE_CASE)

    /** Returns the paths to the fields with a name like [wanted], also in the messages inside of [names]. */
    private fun privateFields(names: Collection<String>, wanted: Regex = ownerOnly): List<String> {
        val seen = mutableSetOf<String>()
        fun walk(name: String): List<String> {
            if (!seen.add(name)) return emptyList()
            return messages.getValue(name).fieldList.flatMap { field ->
                val found = if (wanted in field.name) listOf("$name.${field.name}") else emptyList()
                found + if (field.typeName in messages) walk(field.typeName) else emptyList()
            }
        }
        return names.flatMap(::walk)
    }

    private fun messagesOf(file: String) = files.single { it.name == file }.let { proto -> proto.messageTypeList.map { ".${proto.`package`}.${it.name}" } }

    @Test
    fun messagesForOthersHaveNoFieldForWhatOnlyTheOwnerSees() {
        val shared = files.filter { it.`package` in setOf("artlibrary.federation.v1", "artlibrary.friends.v1") }
        assertEquals(6, shared.size, "${shared.map { it.name }}")
        val names = shared.flatMap { messagesOf(it.name) } + messagesOf("artlibrary/library/v1/account.proto") +
            messagesOf("artlibrary/library/v1/administration.proto") +
            // The owner gets the complete item from this one call.
            (messagesOf("artlibrary/library/v1/sharing.proto") - ".artlibrary.library.v1.SetItemHiddenResponse")
        assertTrue(names.size > 60, "${names.size}")
        assertEquals(emptyList(), privateFields(names))
    }

    /** Who made a record, and that a user typed it, stays on the instance. */
    @Test
    fun noMessageForOthersHasAFieldForTheCreatorOfARecord() {
        val creator = Regex("account|created|manual|external|record_id|cover_key")
        val answers = files.filter { it.`package` == "artlibrary.federation.v1" }.flatMap { messagesOf(it.name) } + ".artlibrary.friends.v1.ReadFriendLibraryResponse"
        assertTrue(".artlibrary.federation.v1.SharedGame" in answers)
        assertEquals(emptyList(), privateFields(answers, creator))
        // The same walk finds the fields in the catalog.
        val inCatalog = privateFields(listOf(".artlibrary.catalog.v1.GetRecordsResponse"), creator)
        assertEquals(listOf("external_keys", "manual"), inCatalog.map { it.substringAfterLast('.') }.sorted())
    }

    /** An import has the reviews and the private notes of books that aren't in the room yet. Only `gateway` gives it to the owner. */
    @Test
    fun noOtherContractUsesATypeOfAnImport() {
        val imports = files.filter { it.`package` == "artlibrary.sync.v1" }
        assertEquals(listOf("artlibrary/sync/v1/imports.proto"), imports.map { it.name })
        assertEquals(emptyList(), (files - imports.toSet()).filter { file -> file.dependencyList.any { it.startsWith("artlibrary/sync/") } }.map { it.name })
        // The names of the fields say what is private, as in the messages of the library.
        val found = privateFields(messagesOf("artlibrary/sync/v1/imports.proto"), Regex("private_notes")).toSet()
        assertEquals(setOf(".artlibrary.sync.v1.BookFacts.private_notes"), found)
    }

    /** Without this, a wrong walk finds nothing and the test above passes. */
    @Test
    fun findsTheFieldInTheMessagesOfTheOwner() {
        val inChange = listOf("LibraryChange.delivery_order", "DeliveryOrder.delivery_ids")
        for ((name, message, others) in listOf(Triple("GetLibraryResponse", "GetLibraryResponse", emptyList()), Triple("SetItemHiddenResponse", "LibraryChange", inChange))) {
            val fields = (others + listOf("Item.private_notes", "SeasonProgress.private_notes", "Item.crossed_out", "Place.crate", "Shelf.hand_item_ids", "$message.crate", "$message.old_shelves", "$message.cut_statuses", "$message.deliveries")).map { ".artlibrary.library.v1.$it" }
            assertEquals(fields.sorted(), privateFields(listOf(".artlibrary.library.v1.$name")).sorted(), name)
        }
    }
}
