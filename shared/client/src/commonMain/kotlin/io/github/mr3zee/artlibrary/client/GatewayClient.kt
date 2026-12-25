package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.client.admin.AccountAdminApi
import io.github.mr3zee.artlibrary.client.admin.HttpAccountAdminApi
import io.github.mr3zee.artlibrary.client.auth.AuthApi
import io.github.mr3zee.artlibrary.client.auth.HttpAuthApi
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.books.HttpBooksApi
import io.github.mr3zee.artlibrary.client.export.ExportApi
import io.github.mr3zee.artlibrary.client.export.HttpExportApi
import io.github.mr3zee.artlibrary.client.federation.FederationAdminApi
import io.github.mr3zee.artlibrary.client.federation.HttpFederationAdminApi
import io.github.mr3zee.artlibrary.client.friends.FriendsApi
import io.github.mr3zee.artlibrary.client.friends.HttpFriendsApi
import io.github.mr3zee.artlibrary.client.friends.HttpSharingApi
import io.github.mr3zee.artlibrary.client.friends.HttpVisitApi
import io.github.mr3zee.artlibrary.client.friends.SharingApi
import io.github.mr3zee.artlibrary.client.friends.VisitApi
import io.github.mr3zee.artlibrary.client.library.HttpLibraryApi
import io.github.mr3zee.artlibrary.client.library.HttpWingsApi
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.library.WingsApi
import io.github.mr3zee.artlibrary.client.records.HttpRecordsApi
import io.github.mr3zee.artlibrary.client.records.RecordsApi
import io.github.mr3zee.artlibrary.domain.Wing
import io.ktor.client.engine.HttpClientEngine

/**
 * HTTP client of the gateway. In a browser, the page must have the origin [baseUrl], because the session cookie isn't
 * sent to another site. On the JVM, one client holds one session.
 *
 * @param baseUrl scheme, host, and port of the gateway, for example `http://localhost:8480`
 * @param engine the HTTP engine, or `null` for the default engine of the platform
 */
class GatewayClient(baseUrl: String, engine: HttpClientEngine? = null) : GatewayApi, AutoCloseable {
    private val http = GatewayHttp(baseUrl, engine)

    override val auth: AuthApi = HttpAuthApi(http)
    override val wings: WingsApi = HttpWingsApi(http)
    override val books: BooksApi = HttpBooksApi(http)
    override val records: RecordsApi = HttpRecordsApi(http)
    override val friends: FriendsApi = HttpFriendsApi(http)
    override val visits: VisitApi = HttpVisitApi(http)
    override val sharing: SharingApi = HttpSharingApi(http)
    override val export: ExportApi = HttpExportApi(http)
    override val federation: FederationAdminApi = HttpFederationAdminApi(http)
    override val accounts: AccountAdminApi = HttpAccountAdminApi(http)

    override fun library(wing: Wing): LibraryApi = HttpLibraryApi(http, wing)

    override fun close() {
        http.close()
    }
}
