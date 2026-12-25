package io.github.mr3zee.artlibrary.api.export

import kotlinx.serialization.Serializable

/**
 * The body of `POST /api/v1/library/export`. The answer is a ZIP file with everything that the owner has in all rooms.
 *
 * @property privateNotes false leaves out all private notes, also the crossed-out ones (P-147). The property has no default, so a body without it is
 * an error.
 */
@Serializable
data class ExportRequest(val privateNotes: Boolean)
