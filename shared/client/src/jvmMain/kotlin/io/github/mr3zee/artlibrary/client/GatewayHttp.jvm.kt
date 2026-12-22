package io.github.mr3zee.artlibrary.client

import io.ktor.client.HttpClientConfig
import io.ktor.client.plugins.cookies.HttpCookies

internal actual fun HttpClientConfig<*>.storeCookies() {
    install(HttpCookies)
}
