package io.github.mr3zee.artlibrary.catalog.source

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull

// The records of the sources have fields with unexpected types. These functions treat such a field as
// absent, so that the other fields of the record stay usable.

internal fun JsonObject.obj(name: String): JsonObject? = this[name] as? JsonObject

internal fun JsonObject.objects(name: String): List<JsonObject> =
    (this[name] as? JsonArray)?.filterIsInstance<JsonObject>().orEmpty()

internal fun JsonObject.string(name: String): String? = this[name]?.asString()

/** Also accepts one text in place of a list. */
internal fun JsonObject.strings(name: String): List<String> = when (val value = this[name]) {
    is JsonArray -> value.mapNotNull { it.asString() }
    else -> listOfNotNull(value?.asString())
}

internal fun JsonObject.int(name: String): Int? = longs(name).firstOrNull()?.takeIf { it in Int.MIN_VALUE..Int.MAX_VALUE }?.toInt()

internal fun JsonObject.longs(name: String): List<Long> {
    val value = this[name]
    return (value as? JsonArray ?: listOfNotNull(value)).mapNotNull { (it as? JsonPrimitive)?.longOrNull }
}

/** Replaces line breaks and control characters, which some records have. A blank text is absent. */
private fun JsonElement.asString(): String? =
    (this as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content
        ?.replace(BLANKS, " ")?.trim()?.ifEmpty { null }

private val BLANKS = Regex("""[\s\p{Cntrl}]+""")
