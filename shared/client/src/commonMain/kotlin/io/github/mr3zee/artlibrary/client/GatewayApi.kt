package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.client.admin.AccountAdminApi
import io.github.mr3zee.artlibrary.client.auth.AuthApi
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.export.ExportApi
import io.github.mr3zee.artlibrary.client.federation.FederationAdminApi
import io.github.mr3zee.artlibrary.client.friends.FriendsApi
import io.github.mr3zee.artlibrary.client.friends.SharingApi
import io.github.mr3zee.artlibrary.client.friends.VisitApi
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.library.WingsApi
import io.github.mr3zee.artlibrary.client.records.RecordsApi
import io.github.mr3zee.artlibrary.domain.Wing

/**
 * The gateway as the view models use it. Each feature has its own API. A call that fails throws a
 * [GatewayException], and [GatewayException.error] has the code. `docs/architecture.md` lists the codes of
 * each call in the section "HTTP API".
 */
interface GatewayApi {
    val auth: AuthApi
    val wings: WingsApi
    val books: BooksApi
    val records: RecordsApi
    val friends: FriendsApi
    val visits: VisitApi
    val sharing: SharingApi
    val export: ExportApi
    val federation: FederationAdminApi
    val accounts: AccountAdminApi

    /**
     * The library of one wing. An ID names the wing itself, so the server doesn't refuse the ID of another wing. A wing that isn't open fails with
     * [ApiErrorCode.NOT_FOUND].
     */
    fun library(wing: Wing): LibraryApi
}

/** The books. An extension, so that a wrapper of the interface needs only [GatewayApi.library] with a wing. */
val GatewayApi.library: LibraryApi get() = library(Wing.BOOKS)
