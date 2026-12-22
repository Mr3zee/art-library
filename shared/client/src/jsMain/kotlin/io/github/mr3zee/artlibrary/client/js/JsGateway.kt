@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js

import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import kotlin.time.Duration.Companion.milliseconds

/** The client for the gateway on the origin of the page. All view models share it. */
internal val gateway by lazy { GatewayClient(baseUrl = js("globalThis.location.origin") as String) }

/**
 * A gateway for the functions that create view models. TypeScript can't call the gateway itself. View
 * models that show the same data must get the same object.
 */
@JsExport
@JsName("Gateway")
class JsGateway internal constructor(internal val api: GatewayApi)

/** Returns the gateway on the origin of the page. Each call returns the same client. */
@JsExport
fun getHttpGateway(): JsGateway = httpGateway

private val httpGateway by lazy { JsGateway(gateway) }

/**
 * Creates a gateway without a server. It has about 40 books, and the data is lost when the page closes.
 *
 * @param delayMillis the duration of each call in milliseconds
 * @param signedIn `false` starts without a session. Sign in with [getDemoUserName] and [getDemoPassword].
 */
@JsExport
fun createInMemoryGateway(delayMillis: Int = 0, signedIn: Boolean = true): JsGateway =
    JsGateway(InMemoryGateway(signedIn = signedIn, delay = delayMillis.milliseconds))

@JsExport
fun getDemoUserName(): String = InMemoryGateway.DEMO_USER_NAME

@JsExport
fun getDemoPassword(): String = InMemoryGateway.DEMO_PASSWORD
