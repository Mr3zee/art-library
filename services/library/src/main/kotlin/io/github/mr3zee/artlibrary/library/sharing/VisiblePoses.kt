package io.github.mr3zee.artlibrary.library.sharing

import io.github.mr3zee.artlibrary.library.ItemTable
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.Column
import org.jetbrains.exposed.v1.core.ResultRow

/** How an item stands or lies among the visible items. */
enum class SharedPose {
    STANDING,

    /** The front cover is to the reader. */
    FACE_OUT,

    /** On the board. */
    LYING,

    /** In the stack of the visible item before it. */
    ON_ITEM_BEFORE,
}

/**
 * Finds the pose of each visible item, in their order.
 *
 * A friend never gets the ID of a stack, because the ID can show a hidden item: a friend sees a film in a stack, later the stack is gone, and later
 * another film has the same stack. Only a hidden item can have kept it. So a pose depends only on the visible item before.
 *
 * @param shelfId the list of the visible item before the first one. `null`: the cart, or no item
 * @param stackId its stack
 */
internal class VisiblePoses(private var shelfId: Uuid? = null, private var stackId: Uuid? = null) {
    fun next(item: ResultRow): SharedPose {
        val stack = item[ItemTable.stackId]
        val isOnItemBefore = stack != null && stack == stackId && item[ItemTable.shelfId] == shelfId
        shelfId = item[ItemTable.shelfId]
        stackId = stack
        return when {
            item[ItemTable.faceOut] -> SharedPose.FACE_OUT
            stack == null -> SharedPose.STANDING
            isOnItemBefore -> SharedPose.ON_ITEM_BEFORE
            else -> SharedPose.LYING
        }
    }

    companion object {
        val COLUMNS: List<Column<*>> = listOf(ItemTable.shelfId, ItemTable.stackId, ItemTable.faceOut)
    }
}
