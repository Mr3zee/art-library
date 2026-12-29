package io.github.mr3zee.artlibrary.api.export

import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.descriptors.SerialKind
import kotlinx.serialization.descriptors.StructureKind
import kotlinx.serialization.descriptors.elementDescriptors
import kotlinx.serialization.descriptors.elementNames
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/** The types of the JSON files by the names of the files. All rooms have one type. */
private val fileTypes: Map<String, SerialDescriptor> = mapOf(
    "manifest.json" to ArchiveManifest.serializer().descriptor,
    "account.json" to ArchiveAccount.serializer().descriptor,
    "rooms/*.json" to ArchiveRoom.serializer().descriptor,
    IMPORTS_FILE to ArchiveImports.serializer().descriptor,
    "records-without-item.json" to ArchiveLooseRecords.serializer().descriptor,
)

/** `schema.json`. It comes from the types of the format, so it can't differ from the files. */
fun archiveSchema(): String {
    val definitions = mutableMapOf<String, JsonObject>()
    val files = fileTypes.mapValues { (_, type) -> schemaOf(type, definitions) }
    val schema = buildJsonObject {
        put("\$schema", "https://json-schema.org/draft/2020-12/schema")
        put("title", "$ARCHIVE_FORMAT, version $ARCHIVE_VERSION")
        put("description", "The property \"files\" has the schema of each JSON file by its name.")
        putJsonObject("files") { for ((name, type) in files) put(name, type) }
        putJsonObject("\$defs") { for ((name, type) in definitions) put(name, type) }
    }
    return schema.toString()
}

private fun schemaOf(type: SerialDescriptor, definitions: MutableMap<String, JsonObject>): JsonObject = when (type.kind) {
    StructureKind.LIST -> buildJsonObject {
        put("type", "array")
        put("items", schemaOf(type.elementDescriptors.first(), definitions))
    }

    StructureKind.CLASS -> {
        val name = type.serialName.removeSuffix("?").substringAfterLast('.')
        if (name !in definitions) {
            definitions[name] = JsonObject(emptyMap())
            definitions[name] = objectSchema(type, definitions)
        }
        buildJsonObject { put("\$ref", "#/\$defs/$name") }
    }

    SerialKind.ENUM -> buildJsonObject {
        put("type", "string")
        putJsonArray("enum") { type.elementNames.forEach { add(it) } }
    }

    PrimitiveKind.STRING -> ofType("string")
    PrimitiveKind.BOOLEAN -> ofType("boolean")
    PrimitiveKind.INT -> ofType("integer")
    else -> error("The archive has no values of the kind ${type.kind}.")
}

private fun ofType(name: String) = JsonObject(mapOf("type" to JsonPrimitive(name)))

/** A property that can be `null` is absent without a value. Each other one is required. */
private fun objectSchema(type: SerialDescriptor, definitions: MutableMap<String, JsonObject>): JsonObject = buildJsonObject {
    val names = type.elementNames.toList()
    put("type", "object")
    putJsonObject("properties") {
        for ((index, name) in names.withIndex()) put(name, schemaOf(type.getElementDescriptor(index), definitions))
    }
    putJsonArray("required") {
        names.filterIndexed { index, _ -> !type.getElementDescriptor(index).isNullable }.forEach { add(it) }
    }
    put("additionalProperties", false)
}
