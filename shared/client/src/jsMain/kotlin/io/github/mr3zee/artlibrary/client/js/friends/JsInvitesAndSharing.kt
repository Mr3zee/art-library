@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.friends

import io.github.mr3zee.artlibrary.api.friends.InviteState
import io.github.mr3zee.artlibrary.api.friends.OwnInvite
import io.github.mr3zee.artlibrary.api.friends.WingSharing
import io.github.mr3zee.artlibrary.client.friends.HiddenItem
import io.github.mr3zee.artlibrary.client.friends.HiddenRoom
import io.github.mr3zee.artlibrary.client.friends.InvitesState
import io.github.mr3zee.artlibrary.client.friends.InvitesViewModel
import io.github.mr3zee.artlibrary.client.friends.SharingState
import io.github.mr3zee.artlibrary.client.friends.SharingViewModel
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.domain.Wing

@JsExport
@JsName("createInvitesViewModel")
fun createJsInvitesViewModel(gateway: JsGateway): JsInvitesViewModel = JsInvitesViewModel(InvitesViewModel(gateway.session.friends))

/** The own invite links. See `InvitesViewModel` in `shared/client`. */
@JsExport
@JsName("InvitesViewModel")
class JsInvitesViewModel internal constructor(private val model: InvitesViewModel) :
    JsViewModel<InvitesView>(model.toViewSource(::InvitesView)) {
    fun refresh() {
        model.refresh()
    }

    fun create() {
        model.create()
    }

    fun putAwayNewLink() {
        model.putAwayNewLink()
    }

    fun revoke(inviteId: String) {
        model.revoke(inviteId)
    }

    fun dismissProblem() {
        model.dismissProblem()
    }
}

/**
 * @property newLink the link that the user made a moment ago, or `null`. It is a secret: don't give it to a test hook or a log.
 * @property newLinkExpiresAtMillis the time in milliseconds, or `null`
 * @property limitReason the reason why the user can't make one more link, or `null`
 */
@JsExport
class InvitesView internal constructor(state: InvitesState) {
    val isLoading: Boolean = state.loading == Loading.Running
    val failure: MessageView? = (state.loading as? Loading.Failed)?.message?.let(::MessageView)
    val links: Array<InviteLinkView> = state.links.map(::InviteLinkView).toTypedArray()
    val newLink: String? = state.newLink?.link
    val newLinkId: String? = state.newLink?.id
    val newLinkExpiresAtMillis: Double? = state.newLink?.expiresAt?.toMillis()
    val isCreating: Boolean = state.isCreating
    val limitReason: MessageView? = state.limitReason?.let(::MessageView)
    val problem: ProblemView? = state.problem?.let(::ProblemView)
}

/**
 * The times are in milliseconds.
 *
 * @property hint the last characters of the link, or `null`
 * @property isUsed a person used the link. The user can't revoke it.
 */
@JsExport
class InviteLinkView internal constructor(invite: OwnInvite) {
    val id: String = invite.id
    val createdAtMillis: Double = invite.createdAt.toMillis()
    val expiresAtMillis: Double = invite.expiresAt.toMillis()
    val hint: String? = invite.hint
    val isUsed: Boolean = invite.state == InviteState.USED
}

@JsExport
@JsName("createSharingViewModel")
fun createJsSharingViewModel(gateway: JsGateway): JsSharingViewModel =
    JsSharingViewModel(gateway.session.run { SharingViewModel(sharing, wings, ::library, api.sharing) })

/** What friends see. See `SharingViewModel` in `shared/client`. */
@JsExport
@JsName("SharingViewModel")
class JsSharingViewModel internal constructor(private val model: SharingViewModel) :
    JsViewModel<SharingView>(model.toViewSource(::SharingView)) {
    fun refresh() {
        model.refresh()
    }

    fun showRatings(isShown: Boolean) {
        model.showRatings(isShown)
    }

    fun showDates(isShown: Boolean) {
        model.showDates(isShown)
    }

    fun showReviews(isShown: Boolean) {
        model.showReviews(isShown)
    }

    fun showWishlist(isShown: Boolean) {
        model.showWishlist(isShown)
    }

    fun showProgress(isShown: Boolean) {
        model.showProgress(isShown)
    }

    /** @param wing the name of an own room, as in [WingSharingView.wing] */
    fun shareWing(wing: String, isShared: Boolean) {
        model.shareWing(Wing.valueOf(wing), isShared)
    }

    fun confirm() {
        model.confirm()
    }

    fun setHidden(itemId: String, isHidden: Boolean) {
        model.setHidden(itemId, isHidden)
    }

    fun tryAgain() {
        model.tryAgain()
    }

    fun dismissProblem() {
        model.dismissProblem()
    }
}

/** See `SharingState` in `shared/client`. @property isLoaded the switches have their values. Before it, they are `false`. */
@JsExport
class SharingView internal constructor(state: SharingState) {
    val isLoaded: Boolean = state.switches != null
    val isLoading: Boolean = state.loading == Loading.Running
    val failure: MessageView? = (state.loading as? Loading.Failed)?.message?.let(::MessageView)
    val showRatings: Boolean = state.switches?.showRatings == true
    val showDates: Boolean = state.switches?.showDates == true
    val showReviews: Boolean = state.switches?.showReviews == true
    val showWishlist: Boolean = state.switches?.showWishlist == true
    val showProgress: Boolean = state.switches?.showProgress == true
    val wings: Array<WingSharingView> = state.wings.map(::WingSharingView).toTypedArray()
    val mustReview: Boolean = state.mustReview
    val reviewCount: Int = state.reviewCount
    val hidden: Array<HiddenRoomView> = state.hidden.map(::HiddenRoomView).toTypedArray()
    val isSaving: Boolean = state.isSaving
    val problem: ProblemView? = state.problem?.let(::ProblemView)
    val canTryAgain: Boolean = state.canTryAgain
}

/** The line "Friends see this room" of an own room. @property wing `BOOKS`, `VIDEO`, or `GAMES` */
@JsExport
class WingSharingView internal constructor(sharing: WingSharing) {
    val wing: String = sharing.wing.name
    val isShared: Boolean = sharing.isShared
}

/**
 * The hidden items of an own room. See `HiddenRoom` in `shared/client`.
 *
 * @property wing `BOOKS`, `VIDEO`, or `GAMES`
 * @property items `null` while the room loads, and after a [failure]
 */
@JsExport
class HiddenRoomView internal constructor(room: HiddenRoom) {
    val wing: String = room.wing.name
    val items: Array<HiddenItemView>? = room.items?.map(::HiddenItemView)?.toTypedArray()
    val failure: MessageView? = room.failure?.let(::MessageView)
}

/**
 * An item that no friend sees. See `HiddenItem` in `shared/client`.
 *
 * @property kind `BOOK`, `FILM`, `SERIES`, or `GAME`
 * @property title `null` when the catalog doesn't have the record
 */
@JsExport
class HiddenItemView internal constructor(item: HiddenItem) {
    val itemId: String = item.itemId
    val kind: String = item.kind.name
    val title: String? = item.title
    val people: Array<String> = item.people.toTypedArray()
    val firstYear: Int? = item.firstYear
    val lastYear: Int? = item.lastYear
}
