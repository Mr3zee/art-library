package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.client.admin.AccountAdminApi
import io.github.mr3zee.artlibrary.client.auth.AuthApi
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.federation.FederationAdminApi
import io.github.mr3zee.artlibrary.client.friends.FriendsApi
import io.github.mr3zee.artlibrary.client.friends.SharingApi
import io.github.mr3zee.artlibrary.client.friends.VisitApi
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.records.RecordsApi

/**
 * The gateway as the view models use it. Each feature has its own API. A call that fails throws a
 * [GatewayException], and [GatewayException.error] has the code. `docs/architecture.md` lists the codes of
 * each call in the section "HTTP API".
 */
interface GatewayApi {
    val auth: AuthApi
    val library: LibraryApi
    val books: BooksApi
    val records: RecordsApi
    val friends: FriendsApi
    val visits: VisitApi
    val sharing: SharingApi
    val federation: FederationAdminApi
    val accounts: AccountAdminApi
}
