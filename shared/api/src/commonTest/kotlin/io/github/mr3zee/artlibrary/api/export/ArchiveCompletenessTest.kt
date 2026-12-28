package io.github.mr3zee.artlibrary.api.export

import io.github.mr3zee.artlibrary.api.library.Library
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.descriptors.PolymorphicKind
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.descriptors.SerialKind
import kotlinx.serialization.descriptors.StructureKind
import kotlinx.serialization.descriptors.elementDescriptors
import kotlinx.serialization.descriptors.elementNames
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.encodeToJsonElement

/** The properties of `Library` that are not in an export, each with its reason. A new property needs a place in the archive, or a line here. */
private val notExported = mapOf(
    "Library.revision" to "the number of the last change is for the synchronization",
    "Library.accountId" to "the ID of the account has a meaning only on this instance",
    "Experience.id" to "nothing else in the archive names a line",
    "CrossedOutLine.id" to "nothing else in the archive names a line",
    "Delivery.id" to "nothing else in the archive names a delivery",
    "Delivery.source" to "it has one value: the reader wrote the list",
    "Delivery.ready" to "it is only for the search. The state of each line is in the archive",
    "DeliveryLine.id" to "nothing else in the archive names a line",
    "DeliveryLine.itemId" to "it is only for the way back, which ends when the trolley leaves. The archive has the item",
    "ItemTray.number" to "the crate doesn't keep a tray. It is only for a request that moves an item",
    "ItemTray.opened" to "it is only for a request that moves an item",
    "ItemTray.crossingItemIds" to "it is only for a request that moves an item",
    "STACK_OF.itemId" to "the crate doesn't keep a pose. It is only for a request that moves an item",
    "BookEdition.isbn10" to "it has the same number as the ISBN-13",
    "BookEdition.source" to "the archive has typedByHand and the name of the source in the key",
    "BookEdition.sourceKey" to "a typed book has one that the catalog made. The key of a source is in the archive, and another test looks at it",
    "RecordCover.key" to "the name of the picture has it",
    "RecordCover.coverUrl" to "it is an address of this instance",
    "RecordCover.smallUrl" to "it is an address of this instance",
    "RecordCover.mediumUrl" to "it is an address of this instance",
)

/** Values with another name in the archive. */
private val renamed = mapOf("READ" to "HISTORY", "OPINION" to "NOT_FINISHED", "NOTES" to "PRIVATE_NOTES")

/** The records of a source, see [ArchiveTest.recordOfASourceHasOnlyWhatNamesIt]. */
private val recordsOfSources = setOf("edition-2", "edition-3", "record-4")

@OptIn(ExperimentalSerializationApi::class)
class ArchiveCompletenessTest {
    @Test
    fun eachPropertyOfTheLibraryIsInTheArchiveOrHasAReason() {
        val found = mutableMapOf<String, MutableSet<String>>()
        for (library in FullLibrary.all) {
            values(Library.serializer().descriptor, archiveJson.encodeToJsonElement(library), found)
        }
        val properties = properties(Library.serializer().descriptor)
        assertEquals(emptySet(), notExported.keys - properties, "These properties don't exist any more.")
        assertEquals(emptySet(), properties - notExported.keys - found.keys, "FullLibrary needs a value for each of these properties.")

        val files = FullLibrary.export(privateNotes = true).filterKeys { it.startsWith("rooms/") }.values
        val exported = files.flatMapTo(mutableSetOf()) { primitives(Json.parseToJsonElement(it)) }
        for ((property, values) in found - notExported.keys) {
            assertEquals(emptyList(), values.map { if (property == "CrossedOutLine.kind") renamed.getValue(it) else it } - exported, "The archive doesn't have these values of $property.")
        }
    }

    /** All properties with a simple value, as `Type.property`. */
    private fun properties(type: SerialDescriptor, seen: MutableSet<String> = mutableSetOf()): Set<String> {
        val result = mutableSetOf<String>()
        fun visit(type: SerialDescriptor) {
            when (type.kind) {
                StructureKind.LIST -> visit(type.elementDescriptors.first())
                is PolymorphicKind -> type.elementDescriptors.last().elementDescriptors.forEach(::visit)
                StructureKind.CLASS -> if (seen.add(type.simpleName)) {
                    for ((index, name) in type.elementNames.withIndex()) {
                        val element = type.getElementDescriptor(index)
                        if (element.isSimple) result += "${type.simpleName}.$name" else visit(element)
                    }
                }

                else -> Unit
            }
        }
        visit(type)
        return result
    }

    private val SerialDescriptor.isSimple: Boolean
        get() = kind !is StructureKind && kind !is PolymorphicKind || (kind == StructureKind.LIST && elementDescriptors.first().isSimple)

    private val SerialDescriptor.simpleName get() = serialName.removeSuffix("?").substringAfterLast('.')

    private fun values(type: SerialDescriptor, json: JsonElement, found: MutableMap<String, MutableSet<String>>) {
        when (json) {
            JsonNull -> Unit
            is JsonArray -> json.forEach { values(type.elementDescriptors.first(), it, found) }
            is JsonObject -> {
                val name = (json["type"] as? JsonPrimitive)?.content.takeIf { type.kind is PolymorphicKind }
                val actual = if (name == null) type else type.elementDescriptors.last().elementDescriptors.first { it.serialName == name }
                if ((json["id"] as? JsonPrimitive)?.content in recordsOfSources) return
                for ((index, property) in actual.elementNames.withIndex()) {
                    val element = actual.getElementDescriptor(index)
                    val value = json[property] ?: continue
                    if (!element.isSimple) values(element, value, found)
                    else primitives(value).ifEmpty { null }?.let { found.getOrPut("${actual.simpleName}.$property", ::mutableSetOf) += it }
                }
            }

            is JsonPrimitive -> Unit
        }
    }

    private fun primitives(json: JsonElement): Set<String> = when (json) {
        JsonNull -> emptySet()
        is JsonPrimitive -> setOf(json.content)
        is JsonArray -> json.flatMapTo(mutableSetOf(), ::primitives)
        is JsonObject -> json.values.flatMapTo(mutableSetOf(), ::primitives)
    }
}
