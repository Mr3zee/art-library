@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js

import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.session.SessionStore
import kotlin.time.Duration.Companion.milliseconds

/**
 * A gateway for the functions that create view models. TypeScript can't call the gateway itself. View
 * models that show the same data must get the same object.
 */
@JsExport
@JsName("Gateway")
class JsGateway internal constructor(internal val api: GatewayApi) {
    internal val session = SessionStore(api)
    internal val library get() = session.library
}

/** Returns the gateway on the origin of the page. Each call returns the same client. */
@JsExport
fun getHttpGateway(): JsGateway = httpGateway

private val httpGateway by lazy { JsGateway(GatewayClient(baseUrl = js("globalThis.location.origin") as String)) }

/**
 * Creates a gateway without a server. It has about 40 books, and the data is lost when the page closes.
 *
 * @param delayMillis the duration of each call in milliseconds, and of the lookup of each book in a list of ISBNs
 * @param signedIn `false` starts without a session. Sign in with [getDemoUserName] and [getDemoPassword].
 * @param generatedBooks more than 0 creates a large library with this number of difficult books on the shelves
 */
@JsExport
fun createInMemoryGateway(delayMillis: Int = 0, signedIn: Boolean = true, generatedBooks: Int = 0): JsGateway =
    JsGateway(
        InMemoryGateway(
            signedIn = signedIn,
            delay = delayMillis.milliseconds,
            batchDelay = delayMillis.milliseconds,
            generatedBooks = generatedBooks,
        ),
    )

/** The next change of the library fails as if the server had a problem. Only a gateway of [createInMemoryGateway] can do it. */
@JsExport
fun failNextChange(gateway: JsGateway) {
    (gateway.api as? InMemoryGateway)?.failNextChange()
}

/** The next lookup or search fails as if the book sources didn't answer. Only a gateway of [createInMemoryGateway] can do it. */
@JsExport
fun failNextLookup(gateway: JsGateway) {
    (gateway.api as? InMemoryGateway)?.failNextLookup()
}

@JsExport
fun getDemoUserName(): String = InMemoryGateway.DEMO_USER_NAME

@JsExport
fun getDemoPassword(): String = InMemoryGateway.DEMO_PASSWORD
