package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.ReorderWingsRequest
import io.github.mr3zee.artlibrary.api.library.Wings
import io.github.mr3zee.artlibrary.client.GatewayHttp
import io.github.mr3zee.artlibrary.client.jsonBody
import io.github.mr3zee.artlibrary.domain.Wing

/** The wings of the signed-in account. Each function returns the state after the call. */
interface WingsApi {
    suspend fun getWings(): Wings

    /**
     * Opens a wing with one empty shelf, as the last room. When the wing is open, nothing changes. A wing that the instance doesn't have fails with
     * [ApiErrorCode.NOT_FOUND].
     */
    suspend fun openWing(wing: Wing): Wings

    /** @param wings each opened wing exactly once. Otherwise, the call fails with [ApiErrorCode.WINGS_CHANGED]. */
    suspend fun reorderWings(wings: List<Wing>): Wings
}

internal class HttpWingsApi(private val http: GatewayHttp) : WingsApi {
    override suspend fun getWings(): Wings = http.get("library/wings")
    override suspend fun openWing(wing: Wing): Wings = http.put("library/wings/$wing")
    override suspend fun reorderWings(wings: List<Wing>): Wings = http.put("library/wings") { jsonBody(ReorderWingsRequest(wings)) }
}
