package io.github.mr3zee.artlibrary.client

import io.ktor.client.HttpClientConfig

// `fetch` sends and stores the cookies of the same origin by default.
internal actual fun HttpClientConfig<*>.storeCookies() = Unit
