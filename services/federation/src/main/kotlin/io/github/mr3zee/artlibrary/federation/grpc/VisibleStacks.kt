package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.federation.v1.SharedPose

/**
 * Corrects the poses when an item is absent for the friend: the catalog doesn't have its record, or the release of the friend doesn't know its kind. When
 * the item at the bottom of a stack is absent, the next one lies on the board.
 *
 * Without this, a friend sees an item that lies on nothing, and learns that an item is absent.
 *
 * @property isOnShownItem the friend sees an item of the current stack, so the next item can lie on it
 */
internal class VisibleStacks(isOnShownItem: Boolean) {
    var isOnShownItem = isOnShownItem
        private set

    /** Returns the pose that the friend gets. Call it for each item in its order. */
    fun show(pose: SharedPose): SharedPose {
        val shown = if (pose == SharedPose.ON_ITEM_BEFORE && !isOnShownItem) SharedPose.LYING else pose
        isOnShownItem = shown == SharedPose.LYING || shown == SharedPose.ON_ITEM_BEFORE
        return shown
    }

    /** The friend doesn't get the item. */
    fun leaveOut(pose: SharedPose) {
        // An item above the bottom changes nothing for the rest of its stack.
        if (pose != SharedPose.ON_ITEM_BEFORE) isOnShownItem = false
    }
}
