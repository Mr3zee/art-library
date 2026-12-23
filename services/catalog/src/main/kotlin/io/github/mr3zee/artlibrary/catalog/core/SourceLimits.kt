package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.domain.ManualEditionLimits

/** The ISBNs of one edition. A wrong record with many ISBNs must not become the result for all of them. */
private const val MAX_ISBNS = 20

/** Cuts the texts of a source to the limits for a manual edition, because clients expect these limits. */
internal fun SourceEdition.withinLimits() = copy(
    // The first one is the ISBN of the request.
    isbns = isbns.take(MAX_ISBNS).toSet(),
    workTitle = workTitle.cut(ManualEditionLimits.TITLE_MAX_LENGTH),
    data = data.copy(
        title = data.title.cut(ManualEditionLimits.TITLE_MAX_LENGTH),
        subtitle = data.subtitle?.cut(ManualEditionLimits.TITLE_MAX_LENGTH),
        authors = data.authors.take(ManualEditionLimits.MAX_AUTHORS)
            .map { it.cut(ManualEditionLimits.AUTHOR_MAX_LENGTH) },
        publisher = data.publisher?.cut(ManualEditionLimits.PUBLISHER_MAX_LENGTH),
    ),
)

private fun String.cut(maxLength: Int): String {
    if (length <= maxLength) return this
    // A character outside the basic plane has two code units.
    val end = if (this[maxLength - 1].isHighSurrogate()) maxLength - 1 else maxLength
    return take(end).trimEnd()
}
