package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.catalog.core.CatalogException
import io.github.mr3zee.artlibrary.catalog.core.CatalogException.Kind
import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.jdbc.select
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant

/**
 * Throws when the account wrote [maxPerDay] books, films, series, and games by hand in the last 24 hours. All kinds count together.
 * Call it after [requireAccountAlone], so that two calls at the same time can't pass the limit together.
 */
internal fun requirePlaceToday(accountId: String, now: Instant, maxPerDay: Int) {
    val dayAgo = (now - 1.days).toSql()
    val books = Editions.select(Editions.id).where { (Editions.createdByAccountId eq accountId) and (Editions.createdAt greater dayAgo) }.count()
    val others = Records.select(Records.id).where { (Records.createdByAccountId eq accountId) and (Records.createdAt greater dayAgo) }.count()
    if (books + others >= maxPerDay) {
        throw CatalogException(
            Kind.BUSY,
            "The account wrote ${books + others} records by hand in the last 24 hours.",
            Refusal(RefusalReason.RECORDS_OF_THE_DAY, max = maxPerDay),
        )
    }
}
