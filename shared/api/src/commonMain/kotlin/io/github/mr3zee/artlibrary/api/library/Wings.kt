package io.github.mr3zee.artlibrary.api.library

import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.serialization.Serializable

/**
 * The response of `GET /api/v1/library/wings` and of each change of the wings. It is small, so a client asks for it before it loads a library.
 *
 * @property opened the wings that the account opened, in the order of the rooms. A new account has none.
 * @property openable the other wings that the instance has. A wing in neither list doesn't exist for this account.
 */
@Serializable
data class Wings(val opened: List<Wing>, val openable: List<Wing>)

/** The body of `PUT /api/v1/library/wings`: all opened wings in the new order. */
@Serializable
data class ReorderWingsRequest(val wings: List<Wing>)
