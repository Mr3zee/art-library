package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.records.writeNames
import io.github.mr3zee.artlibrary.client.toMessage
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.ManualEdition
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.ValidationError
import io.github.mr3zee.artlibrary.domain.ValueName
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.parseAuthors
import io.github.mr3zee.artlibrary.domain.parseTypedDate
import io.github.mr3zee.artlibrary.domain.validateManualEdition

/**
 * @property checked the fields that can show a problem
 * @property editionId the edition that the card corrects, or `null` for a new one
 * @property lineId the line of a delivery that gets the book, or `null`
 */
internal data class ManualInput(
    val dateOrder: DateOrder,
    val texts: Map<ManualField, String> = emptyMap(),
    val checked: Set<ManualField> = emptySet(),
    val editionId: String? = null,
    val lineId: String? = null,
) {
    fun problems(): Map<ManualField, Message> =
        ManualField.entries.mapNotNull { field -> problemOf(field)?.let { field to it } }.toMap()

    /** Returns `null` when a field has a problem. */
    fun toRequest(coverKey: String?): ManualBookRequest? {
        if (problems().isNotEmpty()) return null
        val edition = ManualField.entries.fold(ManualEdition(title = "")) { edition, field ->
            when (val read = edition.with(field, texts[field].orEmpty(), dateOrder)) {
                is Validation.Valid -> read.value
                is Validation.Invalid -> return null
            }
        }
        val valid = (validateManualEdition(edition) as? Validation.Valid)?.value ?: return null
        return ManualBookRequest(
            title = valid.title,
            subtitle = valid.subtitle,
            authors = valid.authors,
            publisher = valid.publisher,
            publishDate = valid.publishDate,
            pageCount = valid.pageCount,
            language = valid.language,
            heightMm = valid.heightMm,
            widthMm = valid.widthMm,
            thicknessMm = valid.thicknessMm,
            coverKey = coverKey,
            isbn13 = valid.isbn13,
        )
    }

    /** Checks one field with the rules for the whole edition. */
    private fun problemOf(field: ManualField): Message? {
        // The rules for the whole edition don't say what is wrong with an ISBN.
        if (field == ManualField.ISBN) return optionalText(texts[field])?.let { (Isbn13.parse(it) as? IsbnParseResult.Invalid)?.error?.toMessage() }
        val edition = ManualEdition(title = "Title").with(field, texts[field].orEmpty(), dateOrder)
        val result = if (edition is Validation.Valid) validateManualEdition(edition.value) else edition
        return (result as? Validation.Invalid)?.toMessage()
    }
}

internal fun BookEdition.toInput(dateOrder: DateOrder) = ManualInput(
    dateOrder,
    texts = mapOf(
        ManualField.TITLE to title,
        ManualField.SUBTITLE to subtitle,
        ManualField.AUTHORS to writeNames(authors),
        ManualField.PUBLISHER to publisher,
        ManualField.PUBLISH_DATE to publishDate,
        ManualField.PAGE_COUNT to pageCount?.toString(),
        ManualField.LANGUAGE to language,
        ManualField.ISBN to isbn13,
        ManualField.HEIGHT to heightMm?.toString(),
        ManualField.WIDTH to widthMm?.toString(),
        ManualField.THICKNESS to thicknessMm?.toString(),
    ).mapValues { it.value.orEmpty() },
    editionId = id,
)

private fun ManualEdition.with(field: ManualField, text: String, dateOrder: DateOrder): Validation<ManualEdition> {
    val value = optionalText(text)
    fun number(name: ValueName, set: (Int) -> ManualEdition): Validation<ManualEdition> = when {
        value == null -> Validation.Valid(this)
        else -> value.toIntOrNull()?.let { Validation.Valid(set(it)) }
            ?: Validation.Invalid(ValidationError.WRONG_FORMAT, name)
    }
    return when (field) {
        ManualField.TITLE -> Validation.Valid(copy(title = text))
        ManualField.SUBTITLE -> Validation.Valid(copy(subtitle = value))
        ManualField.AUTHORS -> Validation.Valid(copy(authors = parseAuthors(text)))
        ManualField.PUBLISHER -> Validation.Valid(copy(publisher = value))
        ManualField.PUBLISH_DATE -> when (val date = value?.let { parseTypedDate(it, dateOrder) }) {
            null -> Validation.Valid(this)
            is Validation.Valid -> Validation.Valid(copy(publishDate = date.value.toString()))
            is Validation.Invalid -> date
        }

        ManualField.PAGE_COUNT -> number(ValueName.PAGE_COUNT) { copy(pageCount = it) }
        ManualField.LANGUAGE -> Validation.Valid(copy(language = value?.lowercase()))
        ManualField.ISBN -> Validation.Valid(copy(isbn13 = value))
        ManualField.HEIGHT -> number(ValueName.HEIGHT) { copy(heightMm = it) }
        ManualField.WIDTH -> number(ValueName.WIDTH) { copy(widthMm = it) }
        ManualField.THICKNESS -> number(ValueName.THICKNESS) { copy(thicknessMm = it) }
    }
}
