package io.github.mr3zee.artlibrary.gateway.export

import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.export.Archive
import io.github.mr3zee.artlibrary.api.export.ArchiveImportRun
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.api.export.HISTORY_FILE
import io.github.mr3zee.artlibrary.api.export.IMPORTS_END
import io.github.mr3zee.artlibrary.api.export.IMPORTS_FILE
import io.github.mr3zee.artlibrary.api.export.archiveName
import io.github.mr3zee.artlibrary.api.export.historyStart
import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.catalog.v1.UploadedCover
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.gateway.AnswerLimits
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
 *
 * @param libraryAnswers the limits for all complete libraries in the memory of the gateway
 */
internal fun Route.exportRoutes(backends: Backends, limits: ExportLimits, libraryAnswers: AnswerLimits) {
    // Not a GET: a link or a picture on another page can't start it.
    route("/library/export") {
        // A browser that leaves must free the place.
        install(HttpRequestLifecycle) { cancelCallOnClose = true }
        post {
            val request = call.receiveJson<ExportRequest>()
            val owner = call.session.account
            setRequestLimit(call.application.timeLimits.export)
            limits.withPlace(owner.id) { place ->
                val data = OwnerData(backends, owner.id, libraryAnswers)
                // All that can fail with a reason for the reader comes before the first byte of the file.
                val sharing = data.sharing()
                val covers = data.covers()
                limits.checkSize(covers.sumOf { it.bytes })
                // Only an account with the room of the books can have an import.
                val importRuns = if (sharing.wings.any { it.wing == Wing.BOOKS }) data.importRuns() else emptyList()
                call.respondZip(place) { zip -> writeExport(zip, request, owner, sharing, covers, importRuns, data) }
            }
        }
    }
}

/** Has only one room, or a part of one picture, in the memory. So it reads each room a second time for the file with the history of all rooms. */
private suspend fun writeExport(
    zip: ZipAnswer, request: ExportRequest, owner: Account, sharing: SharingSettings, covers: List<UploadedCover>,
    importRuns: List<ArchiveImportRun>, data: OwnerData,
) {
    val archive = Archive(request, uploads = covers.associate { it.key to it.file }, softwareVersion, Clock.System.now())
    val wings = sharing.wings.map { it.wing }
    zip.add(archive.account(owner, sharing))
    val used = mutableSetOf<String>()
    for (wing in wings) {
        data.useLibrary(wing) { room ->
            used += room.recordIds
            archive.room(room.library, room.keys).forEach(zip::add)
        }
        zip.send()
    }
    for (cover in covers) zip.picture(cover.file) { write -> data.readCover(cover, write) }
    zip.start(HISTORY_FILE)
    zip.addText(historyStart())
    for (wing in wings) {
        data.useLibrary(wing) { room -> archive.history(room.library).forEach(zip::addText) }
        zip.send()
    }
    zip.start(IMPORTS_FILE)
    zip.addText(archive.importsStart(importRuns))
    if (importRuns.isNotEmpty()) {
        var count = 0
        data.readImportedBooks { book ->
            zip.addText(archive.importedBook(book, isFirst = count == 0))
            if (++count % BOOKS_IN_MEMORY == 0) zip.send()
        }
    }
    zip.addText(IMPORTS_END)
    val (books, media) = data.typedRecords(used)
    archive.end(books, media).forEach(zip::add)
}

/** The number of imported books between two parts for the browser. */
private const val BOOKS_IN_MEMORY = 100

/** The catalog makes the key: the hash of the picture. It stores each picture as a JPEG. */
private val UploadedCover.file: String get() = "covers/$key.jpg"

/**
 * A failure in the middle breaks the connection, so that the browser doesn't take an incomplete file for a complete one.
 *
 * @param place is free before the browser can see the end of the answer: a complete one, and a broken one too
 */
private suspend fun ApplicationCall.respondZip(place: ExportLimits.Place, write: suspend (ZipAnswer) -> Unit) {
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
            } finally {
                place.free()
            }
        }
    } ?: closeConnection()
}

private val softwareVersion: String by lazy {
    val properties = Properties()
    ExportLimits::class.java.getResourceAsStream("/gateway.properties").use(properties::load)
    properties.getProperty("version")
}
