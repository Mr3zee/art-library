package io.github.mr3zee.artlibrary.gateway.friends

import io.github.mr3zee.artlibrary.api.friends.SetHiddenRequest
import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.library.notInLibrary
import io.github.mr3zee.artlibrary.gateway.library.toApi
import io.github.mr3zee.artlibrary.gateway.receiveJson
import io.github.mr3zee.artlibrary.library.v1.GetSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.RemoveFriendsLetterRequest
import io.github.mr3zee.artlibrary.library.v1.SetItemHiddenRequest
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.UpdateSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.util.getOrFail
import io.github.mr3zee.artlibrary.library.v1.SharingSettings as ProtoSharingSettings
import io.github.mr3zee.artlibrary.library.v1.SharingSwitches as ProtoSharingSwitches

/** What the friends of the account see. */
internal fun Route.sharingRoutes(sharing: SharingService) {
    route("/library/sharing") {
        get {
            val response = grpcCall {
                sharing.getSharingSettings(GetSharingSettingsRequest { accountId = call.accountId })
            }
            call.respond(response.settings.toApi())
        }
        put {
            val request = call.receiveJson<SharingSwitches>()
            val response = grpcCall {
                sharing.updateSharingSettings(
                    UpdateSharingSettingsRequest {
                        accountId = call.accountId
                        switches = request.toProto()
                    },
                )
            }
            call.respond(response.settings.toApi())
        }
    }
    delete("/library/sharing/letter") {
        val response = grpcCall { sharing.removeFriendsLetter(RemoveFriendsLetterRequest { accountId = call.accountId }) }
        call.respond(response.settings.toApi())
    }
    put("/library/items/{itemId}/hidden") {
        val request = call.receiveJson<SetHiddenRequest>()
        val response = grpcCall(notInLibrary) {
            sharing.setItemHidden(
                SetItemHiddenRequest {
                    accountId = call.accountId
                    itemId = call.parameters.getOrFail("itemId")
                    hidden = request.hidden
                },
            )
        }
        call.respond(response.change.toApi())
    }
}

private fun ProtoSharingSettings.toApi() = SharingSettings(
    switches = SharingSwitches(
        showRatings = switches.showRatings,
        showDates = switches.showDates,
        showReviews = switches.showReviews,
        showWishlist = switches.showWishlist,
    ),
    reviewed = reviewedByOwner,
    reviewCount = reviewCount,
    friendsLetter = friendsLetter,
)

private fun SharingSwitches.toProto(): ProtoSharingSwitches {
    val api = this
    return ProtoSharingSwitches {
        showRatings = api.showRatings
        showDates = api.showDates
        showReviews = api.showReviews
        showWishlist = api.showWishlist
    }
}
