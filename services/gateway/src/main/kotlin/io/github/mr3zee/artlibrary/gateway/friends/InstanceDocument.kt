package io.github.mr3zee.artlibrary.gateway.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentRequest
import io.github.mr3zee.artlibrary.friends.v1.InstanceSettingsService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.gateway.ApiException
import io.github.mr3zee.artlibrary.gateway.defaultMessage
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.limitPublicRequest
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.server.response.respondText
import io.ktor.server.routing.Route
import io.ktor.server.routing.get

/** The path of the document with the keys of the instance. Other instances read it without a session. */
internal const val INSTANCE_DOCUMENT_PATH = "/.well-known/art-library"

internal fun Route.instanceDocumentRoute(settings: InstanceSettingsService, accounts: AccountService) {
    get(INSTANCE_DOCUMENT_PATH) {
        call.limitPublicRequest()
        val document = try {
            grpcCall { settings.getInstanceDocument(GetInstanceDocumentRequest {}) }.document
        } catch (e: ApiException) {
            // The answer doesn't tell the reason.
            if (e.status == HttpStatusCode.NotFound) throw noDocument()
            throw e
        }
        if (!grpcCall { accounts.getInstanceInfo(GetInstanceInfoRequest {}) }.hasAccounts) throw noDocument()
        call.respondText(document, ContentType.Application.Json)
    }
}

private fun noDocument() =
    ApiException(HttpStatusCode.NotFound, ApiErrorCode.NOT_FOUND, defaultMessage(ApiErrorCode.NOT_FOUND))
