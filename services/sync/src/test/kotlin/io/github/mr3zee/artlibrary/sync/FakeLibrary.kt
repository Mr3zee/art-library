package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.domain.Isbn13
import kotlin.uuid.Uuid

/** Each account can add books, and a delivery has space. */
class FakeLibrary : OwnLibrary {
    override suspend fun checkCanAddBooks(accountId: Uuid) = Unit

    override suspend fun createDelivery(accountId: Uuid, key: String, isbns: List<Isbn13>) =
        CreatedDelivery(Uuid.random(), isbns.map { CreatedDelivery.Line(Uuid.random(), it.value) })
}
