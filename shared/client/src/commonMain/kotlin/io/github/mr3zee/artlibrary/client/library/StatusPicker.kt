package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.Attempt
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import io.github.mr3zee.artlibrary.domain.clothPalette
import io.github.mr3zee.artlibrary.domain.validateCustomStatusName
import io.github.mr3zee.artlibrary.domain.valueOrNull

/**
 * The statuses that a ribbon can have.
 *
 * @property options the built-in statuses, then the statuses of the user
 * @property limitReason the reason why the user can't create another status, or `null`
 * @property draft the status that the user creates or changes, or `null`
 */
data class StatusPicker(
    val options: List<StatusOption> = emptyList(),
    val limitReason: String? = null,
    val draft: StatusDraft? = null,
)

/**
 * @property color `null` for a built-in status: the design has its color
 * @property bookCount the number of books with this status. When it is more than 0, a removal needs a replacement.
 */
data class StatusOption(
    val status: StatusRef,
    val name: String,
    val color: RgbColor?,
    val isSelected: Boolean,
    val bookCount: Int,
)

/**
 * @property statusId `null` for a new status
 * @property color `#rrggbb`
 * @property nameProblem `null` until the user tries to save, except for a name that is too long
 */
data class StatusDraft(
    val statusId: String?,
    val name: String,
    val color: String,
    val nameProblem: String? = null,
    val colorProblem: String? = null,
    val isSaving: Boolean = false,
)

/**
 * @property itemId the book that gets a new status
 * @property attempt the last try to create the status when its result is unknown
 */
internal data class StatusInput(
    val itemId: String,
    val statusId: String?,
    val name: String,
    val color: String,
    val showsProblems: Boolean = false,
    val isSaving: Boolean = false,
    val attempt: Attempt<CustomStatusRequest>? = null,
) {
    fun toRequest(): CustomStatusRequest? {
        val name = validateCustomStatusName(name).valueOrNull() ?: return null
        val color = RgbColor.parse(color).valueOrNull() ?: return null
        return CustomStatusRequest(name, color.toString())
    }

    fun toDraft(): StatusDraft {
        val isTooLong = name.trim().length > LibraryLimits.CUSTOM_STATUS_NAME_MAX_LENGTH
        return StatusDraft(
            statusId = statusId,
            name = name,
            color = color,
            nameProblem = (validateCustomStatusName(name) as? Validation.Invalid)?.message
                ?.takeIf { showsProblems || isTooLong },
            colorProblem = (RgbColor.parse(color) as? Validation.Invalid)?.message?.takeIf { showsProblems },
            isSaving = isSaving,
        )
    }
}

internal fun CustomStatus.matches(request: CustomStatusRequest) = name == request.name && color == request.color

internal fun Library.statusPicker(item: LibraryItem?, input: StatusInput?): StatusPicker {
    val counts = items.groupingBy { it.status }.eachCount()
    fun option(status: StatusRef, name: String, color: RgbColor?) =
        StatusOption(status, name, color, isSelected = item?.status == status, bookCount = counts[status] ?: 0)
    return StatusPicker(
        options = builtInStatusesOf(ItemKind.BOOK).map { option(StatusRef.BuiltIn(it), Messages.nameOf(it), color = null) } +
            customStatuses.map { option(StatusRef.Custom(it.id), it.name, RgbColor.parse(it.color).valueOrNull()) },
        limitReason = if (hasStatusLimit()) Messages.STATUS_LIMIT else null,
        draft = input?.toDraft(),
    )
}

internal fun Library.hasStatusLimit() = customStatuses.size >= LibraryLimits.MAX_CUSTOM_STATUSES

/** Returns a color that no other status has, as long as there is one. */
internal fun Library.freeStatusColor(): String {
    val used = customStatuses.map { it.color }
    val colors = clothPalette.map { it.toString() }
    return colors.firstOrNull { it !in used } ?: colors.first()
}
