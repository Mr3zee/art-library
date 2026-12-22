package io.github.mr3zee.artlibrary.client.js

import io.github.mr3zee.artlibrary.client.GatewayClient

/** The client for the gateway on the origin of the page. All view models share it. */
internal val gateway by lazy { GatewayClient(baseUrl = js("globalThis.location.origin") as String) }
