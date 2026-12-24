package io.github.mr3zee.artlibrary.gateway

import io.ktor.http.CacheControl
import io.ktor.http.HttpHeaders
import io.ktor.server.http.content.LocalFileContent
import io.ktor.server.http.content.staticFiles
import io.ktor.server.request.path
import io.ktor.server.response.header
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import java.io.File

internal const val WEB_INDEX = "index.html"

/** The directory of the files with a content hash in the name. It is the default of Vite. */
private const val ASSETS = "assets"

private object Immutable : CacheControl(null) {
    override fun toString() = "immutable"
}

/** Serves the built web app from [dir]. A path without a file gets the page, because the web app has its own routes. */
internal fun Route.webApp(dir: File) {
    val assets = dir.resolve(ASSETS)
    val index = dir.resolve(WEB_INDEX)
    staticFiles("/", dir, index = WEB_INDEX) {
        enableAutoHeadResponse()
        filter { isApiPath(it.request.path()) }
        exclude { !it.isIn(dir) }
        modify { _, call -> call.allowCompression() }
        cacheControl { file ->
            if (file.startsWith(assets)) {
                listOf(CacheControl.MaxAge(365 * 24 * 60 * 60, visibility = CacheControl.Visibility.Public), Immutable)
            } else {
                listOf(CacheControl.NoCache(null))
            }
        }
        fallback { _, call ->
            // After an update, an old page asks for assets that don't exist. The page isn't a valid answer for a script.
            if (firstSegment(call.request.path()) != ASSETS && index.isIn(dir)) {
                call.response.header(HttpHeaders.CacheControl, CacheControl.NoCache(null).toString())
                call.allowCompression()
                call.respond(LocalFileContent(index))
            }
        }
    }
}

/** Follows symbolic links, so a link in [dir] can't publish a file outside of it. */
private fun File.isIn(dir: File): Boolean = canonicalFile.startsWith(dir.canonicalFile)
