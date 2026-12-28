package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.FriendInvite
import io.github.mr3zee.artlibrary.api.friends.InviteState
import io.github.mr3zee.artlibrary.api.friends.OwnInvite
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.domain.FriendLimits
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.time.Clock

/**
 * The own invite links. To use the link of another person, see [FriendsViewModel.typeRecipient].
 *
 * @property links the links that didn't expire, without their secret, the oldest first
 * @property newLink the link that the user made a moment ago. No call returns it a second time. It is a secret.
 * @property limitReason the reason why the user can't make one more link, or `null`
 */
data class InvitesState(
    val loading: Loading = Loading.NotStarted,
    val links: List<OwnInvite> = emptyList(),
    val newLink: FriendInvite? = null,
    val isCreating: Boolean = false,
    val limitReason: Message? = null,
    val problem: Problem? = null,
)

/** Makes, lists, and revokes the invite links of the reader. A link leaves the state when it expires. */
class InvitesViewModel(
    private val store: FriendsStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val clock: Clock = Clock.System,
) : ViewModel<InvitesState>(InvitesState(), dispatcher) {
    private var owner = store.state.value.owner
    private var expiry: Job? = null

    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { show() } }
        scope.launch { store.load() }
    }

    fun refresh() {
        show(problem = null)
        scope.launch { store.refresh() }
    }

    fun create() {
        if (state.value.isCreating || state.value.limitReason != null) return
        show(newLink = null, isCreating = true, problem = null)
        val owner = owner
        scope.launch {
            var link: FriendInvite? = null
            val error = store.change {
                link = createInvite()
                getFriends()
            }
            if (owner != store.state.value.owner) return@launch
            // The link exists also when the new list didn't load.
            show(newLink = link, isCreating = false, problem = if (link == null) error?.toFriendProblem(ClientMessages.friendsInviteLimit(FriendLimits.MAX_OPEN_INVITES)) else null)
        }
    }

    /** Forgets the text of the new link. The link stays open. */
    fun putAwayNewLink() {
        show(newLink = null)
    }

    /** Stops an open link at once. When a person used it a moment before, the list shows it as used, and the friendship stays. */
    fun revoke(inviteId: String) {
        show(newLink = state.value.newLink?.takeIf { it.id != inviteId }, problem = null)
        val owner = owner
        scope.launch {
            val error = store.change { revokeInvite(inviteId) } ?: return@launch
            if (error.isGone || error.error?.code == ApiErrorCode.INVITE_USED) return@launch
            if (owner == store.state.value.owner) show(problem = error.toFriendProblem())
        }
    }

    fun dismissProblem() {
        show(problem = null)
    }

    private fun show(
        newLink: FriendInvite? = state.value.newLink,
        isCreating: Boolean = state.value.isCreating,
        problem: Problem? = state.value.problem,
    ) {
        expiry?.cancel()
        val stored = store.state.value
        if (stored.owner != owner) {
            owner = stored.owner
            mutableState.value = InvitesState(stored.loading)
            return
        }
        val now = clock.now()
        val links = stored.friends?.invites.orEmpty().filter { it.expiresAt > now }
        val open = links.count { it.state == InviteState.OPEN }
        mutableState.value = InvitesState(
            loading = stored.loading,
            links = links,
            newLink = newLink?.takeIf { it.expiresAt > now },
            isCreating = isCreating,
            limitReason = if (open >= FriendLimits.MAX_OPEN_INVITES) ClientMessages.friendsInviteLimit(FriendLimits.MAX_OPEN_INVITES) else null,
            problem = problem,
        )
        val next = (links.map { it.expiresAt } + listOfNotNull(state.value.newLink?.expiresAt)).minOrNull() ?: return
        expiry = scope.launch {
            delay(next - now)
            show()
        }
    }
}
