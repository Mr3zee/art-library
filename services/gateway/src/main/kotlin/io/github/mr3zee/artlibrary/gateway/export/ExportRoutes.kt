package io.github.mr3zee.artlibrary.gateway.export

import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.export.Archive
import io.github.mr3zee.artlibrary.api.export.ArchiveFile
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.api.export.archiveName
import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.catalog.v1.UploadedCover
import io.github.mr3zee.artlibrary.gateway.Backends
import io.github.mr3zee.artlibrary.gateway.auth.session
import io.github.mr3zee.artlibrary.gateway.closeConnection
import io.github.mr3zee.artlibrary.gateway.failBrokenAnswer
import io.github.mr3zee.artlibrary.gateway.receiveJson
import io.github.mr3zee.artlibrary.gateway.setRequestLimit
import io.github.mr3zee.artlibrary.gateway.timeLimits
import io.ktor.http.ContentDisposition
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.install
import io.ktor.server.http.HttpRequestLifecycle
import io.ktor.server.response.header
import io.ktor.server.response.respondBytesWriter
import io.ktor.server.routing.Route
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import java.util.Properties
import kotlin.time.Clock
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The export of everything that the owner of the session has. It has private notes and hidden items, so the only account that it knows is the one of
 * the session. The file goes to the browser while the gateway makes it: nothing is stored.
 */
internal fun Route.exportRoutes(backends: Backends, limits: ExportLimits) {
    // Not a GET: a link or a picture on another page can't start it.
    route("/library/export") {
        // A browser that leaves must free the place.
        install(HttpRequestLifecycle) { cancelCallOnClose = true }
        post {
            val request = call.receiveJson<ExportRequest>()
            val owner = call.session.account
            setRequestLimit(call.application.timeLimits.export)
            limits.withPlace(owner.id) {
                val data = OwnerData(backends, owner.id)
                // All that can fail with a reason for the reader comes before the first byte of the file.
                val sharing = data.sharing()
                val covers = data.covers()
                limits.checkSize(covers.sumOf { it.bytes })
                call.respondZip { zip -> writeExport(zip, request, owner, sharing, covers, data) }
            }
        }
    }
}

/** Has one room, or a part of one picture, in the memory. */
private suspend fun writeExport(
    zip: ZipAnswer, request: ExportRequest, owner: Account, sharing: SharingSettings, covers: List<UploadedCover>, data: OwnerData,
) {
    val archive = Archive(request, uploads = covers.associate { it.key to it.file }, softwareVersion, Clock.System.now())
    zip.write(archive.account(owner, sharing))
    val used = mutableSetOf<String>()
    for (wing in sharing.wings.map { it.wing }) {
        val room = data.library(wing)
        used += room.recordIds
        zip.write(archive.room(room.library, room.keys))
    }
    for (cover in covers) zip.picture(cover.file) { write -> data.readCover(cover, write) }
    val (books, media) = data.typedRecords(used)
    zip.write(archive.end(books, media))
}

/** The catalog makes the key: the hash of the picture. It stores each picture as a JPEG. */
private val UploadedCover.file: String get() = "covers/$key.jpg"

private suspend fun ZipAnswer.write(files: List<ArchiveFile>) = files.forEach { write(it) }

/** A failure in the middle breaks the connection, so that the browser doesn't take an incomplete file for a complete one. */
private suspend fun ApplicationCall.respondZip(write: suspend (ZipAnswer) -> Unit) {
    val name = archiveName(Clock.System.now())
    response.header(HttpHeaders.ContentDisposition, ContentDisposition.Attachment.withParameter(ContentDisposition.Parameters.FileName, name).toString())
    withTimeoutOrNull(application.timeLimits.export) {
        respondBytesWriter(ContentType.Application.Zip) {
            try {
                withContext(Dispatchers.Default) { ZipAnswer(this@respondBytesWriter).complete(write) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                failBrokenAnswer(e)
            }
        }
    } ?: closeConnection()
}

private val softwareVersion: String by lazy {
    val properties = Properties()
    ExportLimits::class.java.getResourceAsStream("/gateway.properties").use(properties::load)
    properties.getProperty("version")
}
