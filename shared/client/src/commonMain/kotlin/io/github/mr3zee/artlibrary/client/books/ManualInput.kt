package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.records.writeNames
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.ManualEdition
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.ValidationError
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.parseAuthors
import io.github.mr3zee.artlibrary.domain.parseTypedDate
import io.github.mr3zee.artlibrary.domain.validateManualEdition

/**
 * @property checked the fields that can show a problem
 * @property editionId the edition that the card corrects, or `null` for a new one
 */
internal data class ManualInput(
    val dateOrder: DateOrder,
    val texts: Map<ManualField, String> = emptyMap(),
    val checked: Set<ManualField> = emptySet(),
    val editionId: String? = null,
) {
    fun problems(): Map<ManualField, String> =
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
    private fun problemOf(field: ManualField): String? {
        val edition = ManualEdition(title = "Title").with(field, texts[field].orEmpty(), dateOrder)
        val result = if (edition is Validation.Valid) validateManualEdition(edition.value) else edition
        return (result as? Validation.Invalid)?.message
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
    fun number(set: (Int) -> ManualEdition): Validation<ManualEdition> = when {
        value == null -> Validation.Valid(this)
        else -> value.toIntOrNull()?.let { Validation.Valid(set(it)) }
            ?: Validation.Invalid(ValidationError.WRONG_FORMAT, Messages.NOT_A_NUMBER)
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

        ManualField.PAGE_COUNT -> number { copy(pageCount = it) }
        ManualField.LANGUAGE -> Validation.Valid(copy(language = value?.lowercase()))
        ManualField.ISBN -> Validation.Valid(copy(isbn13 = value))
        ManualField.HEIGHT -> number { copy(heightMm = it) }
        ManualField.WIDTH -> number { copy(widthMm = it) }
        ManualField.THICKNESS -> number { copy(thicknessMm = it) }
    }
}
