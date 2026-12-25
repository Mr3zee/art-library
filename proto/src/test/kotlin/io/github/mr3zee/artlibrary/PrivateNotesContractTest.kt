package io.github.mr3zee.artlibrary

import com.google.protobuf.DescriptorProtos.DescriptorProto
import com.google.protobuf.DescriptorProtos.FileDescriptorSet
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * No message that a friend, a visitor, another instance, or an administrator can get has a place for what only the owner sees: the private notes, the
 * crate, the labels of removed shelves, the cut statuses, and the order by hand.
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

    /** Returns the paths to the fields that only the owner may get, also in the messages inside of [names]. */
    private fun privateFields(names: Collection<String>): List<String> {
        val seen = mutableSetOf<String>()
        fun walk(name: String): List<String> {
            if (!seen.add(name)) return emptyList()
            return messages.getValue(name).fieldList.flatMap { field ->
                val found = if (Regex("private|note|crate|crossed|old_shel|cut_status|hand_item", RegexOption.IGNORE_CASE) in field.name) listOf("$name.${field.name}") else emptyList()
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

    /** Without this, a wrong walk finds nothing and the test above passes. */
    @Test
    fun findsTheFieldInTheMessagesOfTheOwner() {
        for ((name, message) in mapOf("GetLibraryResponse" to "GetLibraryResponse", "SetItemHiddenResponse" to "LibraryChange")) {
            val fields = listOf("Item.private_notes", "SeasonProgress.private_notes", "Item.crossed_out", "Place.crate", "Shelf.hand_item_ids", "$message.crate", "$message.old_shelves", "$message.cut_statuses").map { ".artlibrary.library.v1.$it" }
            assertEquals(fields.sorted(), privateFields(listOf(".artlibrary.library.v1.$name")).sorted(), name)
        }
    }
}
