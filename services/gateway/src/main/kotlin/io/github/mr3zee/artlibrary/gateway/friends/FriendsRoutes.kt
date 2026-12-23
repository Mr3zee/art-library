package io.github.mr3zee.artlibrary.gateway.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.AcceptLetterRequest
import io.github.mr3zee.artlibrary.api.friends.AddBlockRequest
import io.github.mr3zee.artlibrary.api.friends.ConfirmLockRequest
import io.github.mr3zee.artlibrary.api.friends.SendFriendRequest
import io.github.mr3zee.artlibrary.friends.v1.CancelRequestRequest
import io.github.mr3zee.artlibrary.friends.v1.ConfirmNewLockRequest
import io.github.mr3zee.artlibrary.friends.v1.CreateInviteRequest
import io.github.mr3zee.artlibrary.friends.v1.DeclineLetterRequest
import io.github.mr3zee.artlibrary.friends.v1.Friends
import io.github.mr3zee.artlibrary.friends.v1.FriendsService
import io.github.mr3zee.artlibrary.friends.v1.GetFriendsRequest
import io.github.mr3zee.artlibrary.friends.v1.RemoveBlockRequest
import io.github.mr3zee.artlibrary.friends.v1.RemoveFriendRequest
import io.github.mr3zee.artlibrary.friends.v1.RevokeInviteRequest
import io.github.mr3zee.artlibrary.friends.v1.SendRequestRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.receiveJson
import io.ktor.http.HttpStatusCode
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.RoutingContext
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.util.getOrFail
import kotlinx.rpc.grpc.GrpcStatusCode
import io.github.mr3zee.artlibrary.friends.v1.AcceptLetterRequest as ProtoAcceptLetterRequest
import io.github.mr3zee.artlibrary.friends.v1.AddBlockRequest as ProtoAddBlockRequest

private val SEND_ERRORS = mapOf(
    GrpcStatusCode.INVALID_ARGUMENT to ApiErrorCode.INVALID_ADDRESS,
    GrpcStatusCode.PERMISSION_DENIED to ApiErrorCode.FEDERATION_NOT_ALLOWED,
    GrpcStatusCode.ALREADY_EXISTS to ApiErrorCode.ALREADY_FRIENDS,
    GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.ADDRESS_BLOCKED,
    GrpcStatusCode.ABORTED to ApiErrorCode.LOCK_CHANGED,
)

private val ACCEPT_ERRORS = mapOf(
    GrpcStatusCode.PERMISSION_DENIED to ApiErrorCode.FEDERATION_NOT_ALLOWED,
    GrpcStatusCode.ABORTED to ApiErrorCode.LOCK_CHANGED,
)

/** @param publicUrl the address of the web app, for the invite links */
internal fun Route.friendsRoutes(friends: FriendsService, publicUrl: String) {
    route("/friends") {
        get { respondFriends { friends.getFriends(GetFriendsRequest { accountId = call.accountId }).friends } }

        // P-046: the sender must not learn why a request has no success. So this route makes the same calls in each case.
        post("/requests") {
            val request = call.receiveJson<SendFriendRequest>()
            val address = parseAddress(request.address)
            val ticket = request.invite?.toProto()
            respondFriends(SEND_ERRORS) {
                friends.sendRequest(
                    SendRequestRequest {
                        accountId = call.accountId
                        to = address
                        ticket?.let { invite = it }
                    },
                ).friends
            }
        }
        delete("/requests/{requestId}") {
            respondFriends(mapOf(GrpcStatusCode.ALREADY_EXISTS to ApiErrorCode.ALREADY_FRIENDS)) {
                friends.cancelRequest(
                    CancelRequestRequest {
                        accountId = call.accountId
                        requestId = id("requestId")
                    },
                ).friends
            }
        }

        post("/letters/{letterId}/accept") {
            val request = call.receiveJson<AcceptLetterRequest>()
            respondFriends(ACCEPT_ERRORS) {
                friends.acceptLetter(
                    ProtoAcceptLetterRequest {
                        accountId = call.accountId
                        letterId = id("letterId")
                        request.confirmedKeyId?.let { confirmedKeyId = it }
                    },
                ).friends
            }
        }
        post("/letters/{letterId}/decline") {
            respondFriends {
                friends.declineLetter(
                    DeclineLetterRequest {
                        accountId = call.accountId
                        letterId = id("letterId")
                    },
                ).friends
            }
        }

        delete("/{friendId}") {
            respondFriends {
                friends.removeFriend(
                    RemoveFriendRequest {
                        accountId = call.accountId
                        friendId = id("friendId")
                    },
                ).friends
            }
        }
        put("/{id}/lock") {
            val request = call.receiveJson<ConfirmLockRequest>()
            respondFriends(mapOf(GrpcStatusCode.ABORTED to ApiErrorCode.LOCK_CHANGED)) {
                friends.confirmNewLock(
                    ConfirmNewLockRequest {
                        accountId = call.accountId
                        id = id("id")
                        confirmedKeyId = request.confirmedKeyId
                    },
                ).friends
            }
        }

        post("/invites") {
            val invite = grpcCall { friends.createInvite(CreateInviteRequest { accountId = call.accountId }) }
            call.respond(HttpStatusCode.Created, invite.toApi(publicUrl))
        }
        delete("/invites/{inviteId}") {
            respondFriends(mapOf(GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.INVITE_USED)) {
                friends.revokeInvite(
                    RevokeInviteRequest {
                        accountId = call.accountId
                        inviteId = id("inviteId")
                    },
                ).friends
            }
        }

        post("/blocks") {
            val blockTarget = call.receiveJson<AddBlockRequest>().target.toProto()
            respondFriends(mapOf(GrpcStatusCode.INVALID_ARGUMENT to ApiErrorCode.INVALID_ADDRESS)) {
                friends.addBlock(
                    ProtoAddBlockRequest {
                        accountId = call.accountId
                        target = blockTarget
                    },
                ).friends
            }
        }
        delete("/blocks/{blockId}") {
            respondFriends {
                friends.removeBlock(
                    RemoveBlockRequest {
                        accountId = call.accountId
                        blockId = id("blockId")
                    },
                ).friends
            }
        }
    }
}

private fun RoutingContext.id(name: String): String = call.parameters.getOrFail(name)

private suspend fun RoutingContext.respondFriends(
    codes: Map<GrpcStatusCode, ApiErrorCode> = emptyMap(),
    change: suspend () -> Friends,
) = call.respond(grpcCall(codes) { change() }.toApi())
