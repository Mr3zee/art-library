package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.session.SessionPhase
import io.github.mr3zee.artlibrary.client.session.SessionStore
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant

/**
 * @property loading the state of the last request for the friends
 * @property letters the oldest first. It is empty until the app knows which ones are opened, or can't find out. A letter without a time counts from the moment when this app saw it.
 * @property readIds the letters that the user opened, on each device
 * @property busyIds the letters with an action that didn't end yet
 * @property isComplete the first request for all kinds of letters ended, so a letter that comes after it is new. The letters that waited before the
 *   sign-in come in several answers.
 * @property problem the reason why the last action failed, until the next action
 */
data class LettersState(
    val loading: Loading = Loading.NotStarted,
    val letters: List<MailLetter> = emptyList(),
    val readIds: Set<String> = emptySet(),
    val busyIds: Set<String> = emptySet(),
    val isComplete: Boolean = false,
    val problem: Problem? = null,
)

/**
 * The mail: everything that waits for the reader, from the friends, the sharing settings, the account, and the instance.
 *
 * The server sends no event for a new letter. So this view model asks at the sign-in, when the page becomes visible or gets the focus, and at each
 * [interval] while the page is visible. It asks nothing on a hidden page and without a session.
 */
class LettersViewModel(
    private val session: SessionStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val clock: Clock = Clock.System,
    private val interval: Duration = INTERVAL,
) : ViewModel<LettersState>(LettersState(), dispatcher) {
    private val friends = session.friends
    private val sharing = session.sharing
    private val settings = session.administration.settings
    private var opened = OpenedLetterList(session.api.auth)
    private var owner = friends.state.value.owner

    /** The time when the app saw a letter without a time. */
    private val firstSeen = mutableMapOf<String, Instant>()

    private var isVisible = true
    private var accountId: String? = null
    private var askedAt = Instant.DISTANT_PAST

    /** All requests of the first round for this account have an answer, or they failed. */
    private var hasAsked = false
    private var timer: Job? = null

    override fun onFirstSubscribe() {
        scope.launch { friends.state.collect { show() } }
        scope.launch { sharing.state.collect { show() } }
        // The key cabinet changes the same settings, so the letter about the key goes away with its cause.
        scope.launch { settings.state.collect { show() } }
        scope.launch {
            session.state.collect {
                val id = account?.id
                if (id != accountId) {
                    accountId = id
                    askedAt = Instant.DISTANT_PAST
                    hasAsked = false
                    opened = OpenedLetterList(session.api.auth)
                    schedule(MIN_GAP)
                }
                show()
            }
        }
    }

    private val account: Account? get() = (session.state.value.phase as? SessionPhase.SignedIn)?.account

    /** Call it for each change of the visibility of the page. */
    fun setPageVisible(isVisible: Boolean) {
        if (isVisible == this.isVisible) return
        this.isVisible = isVisible
        schedule(MIN_GAP)
    }

    /** Looks for new letters now, for example at a focus of the window or when the address book opens. Many calls make one request in [MIN_GAP]. */
    fun refresh() {
        schedule(MIN_GAP)
    }

    /** Asks [gap] after the last request, and then at each interval. */
    private fun schedule(gap: Duration) {
        timer?.cancel()
        if (!isVisible || accountId == null) return
        timer = scope.launch {
            delay(askedAt + gap - clock.now())
            while (true) {
                askedAt = clock.now()
                // Not a part of the timer: a hidden page doesn't cancel a request.
                this@LettersViewModel.scope.launch { ask() }
                delay(interval)
            }
        }
    }

    /**
     * The list of the opened letters comes first. Each letter of it was there before, so a letter that the later answers don't have is gone. An app that
     * asks the other way round could forget a letter that came, and that another device opened, between the two answers.
     */
    private suspend fun ask() {
        val asker = accountId
        val opened = opened
        val known = opened.synchronize()
        if (asker != accountId) return
        show()
        // This call also updates the account with the letter about its password.
        friends.refresh()
        sharing.refresh()
        // Only for an administrator. Without the role, it sends no call.
        settings.refresh()
        if (asker != accountId) return
        if (!hasAsked) {
            hasAsked = true
            show()
        }
        if (known != null && hasAllLetters()) opened.forget(known - state.value.letters.mapTo(mutableSetOf()) { it.id })
    }

    /** Each kind of letter has its last answer. After a failure, a letter can be missing that still exists. */
    private fun hasAllLetters(): Boolean = friends.state.value.loading == Loading.Done && sharing.state.value.loading == Loading.Done &&
        (account?.role != AccountRole.ADMINISTRATOR || settings.state.value.run { value != null && !isLoading && problem == null })

    /** The user opened the letter. */
    fun read(letterId: String) {
        if (find(letterId) == null || letterId in opened.ids) return
        val opened = opened
        opened.add(letterId)
        show()
        scope.launch { opened.send() }
    }

    /**
     * Accepts a friend request.
     *
     * @param confirmedKeyId the offered key that the user saw, for a letter with a new lock
     */
    fun accept(letterId: String, confirmedKeyId: String? = null) {
        val letter = find(letterId) as? MailLetter.Request ?: return
        change(letter) { acceptLetter(letter.id, confirmedKeyId) }
    }

    /** Nobody learns it, and no list keeps it (P-059). */
    fun decline(letterId: String) {
        val letter = find(letterId) as? MailLetter.Request ?: return
        change(letter) { declineLetter(letter.id) }
    }

    /** The user compared the keys, and the new lock is right. @param confirmedKeyId the offered key that the user saw */
    fun confirmLock(letterId: String, confirmedKeyId: String) {
        val letter = find(letterId) as? MailLetter.NewLock ?: return
        change(letter) { confirmNewLock(letter.targetId, confirmedKeyId) }
    }

    /** Removes the friend or the sent request that the letter is about. */
    fun endContact(letterId: String) {
        when (val letter = find(letterId)) {
            is MailLetter.NewLock -> change(letter) {
                if (letter.isFriend) removeFriend(letter.targetId) else cancelRequest(letter.targetId)
            }

            is MailLetter.InviteUsed -> letter.friendId?.let { id ->
                change(letter) {
                    val left = removeFriend(id)
                    if (left.letters.any { it.id == letter.id }) declineLetter(letter.id) else left
                }
            }

            else -> return
        }
    }

    /** Blocks the sender of a request, or with [wholeDomain] each person of the sender's instance. The sender doesn't learn it. */
    fun blockSender(letterId: String, wholeDomain: Boolean = false) {
        val letter = find(letterId) as? MailLetter.Request ?: return
        val domain = letter.address.substringAfter('@', "")
        if (wholeDomain && domain.isEmpty()) return
        change(letter) { addBlock(if (wholeDomain) BlockTarget.Domain(domain) else BlockTarget.Address(letter.address)) }
    }

    /** Removes a letter that needs no decision. See [MailLetter.canPutAway]. */
    fun putAway(letterId: String) {
        when (val letter = find(letterId)) {
            is MailLetter.InviteUsed, is MailLetter.Other -> change(letter) { declineLetter(letter.id) }
            is MailLetter.InviteNotValid -> change(letter) { cancelRequest(letter.requestId) }
            is MailLetter.FriendsExist -> run(letter) { sharing.removeFriendsLetter() }
            is MailLetter.PasswordLinkUsed -> run(letter) {
                try {
                    session.removePasswordLetter()
                    null
                } catch (e: GatewayException) {
                    e
                }
            }

            is MailLetter.Request, is MailLetter.NewLock, is MailLetter.InstanceKey, null -> return
        }
    }

    fun dismissProblem() {
        show(problem = null)
    }

    private fun find(letterId: String): MailLetter? =
        state.value.letters.find { it.id == letterId }?.takeIf { letterId !in state.value.busyIds }

    private fun change(letter: MailLetter, send: suspend FriendsApi.() -> Friends) {
        run(letter) { friends.change(send = send) }
    }

    private fun run(letter: MailLetter, action: suspend () -> GatewayException?) {
        show(busyIds = state.value.busyIds + letter.id, problem = null)
        val owner = owner
        scope.launch {
            val error = action()?.takeUnless { it.isGone }
            if (owner != friends.state.value.owner) return@launch
            show(busyIds = state.value.busyIds - letter.id, problem = error?.toFriendProblem() ?: state.value.problem)
        }
    }

    private fun show(
        busyIds: Set<String> = state.value.busyIds,
        problem: Problem? = state.value.problem,
    ) {
        val stored = friends.state.value
        if (stored.owner != owner) {
            owner = stored.owner
            firstSeen.clear()
            hasAsked = false
            mutableState.value = LettersState(stored.loading)
            return
        }
        val letters = if (!opened.isAsked) emptyList() else buildList {
            addAll(stored.friends?.mail().orEmpty())
            if (sharing.state.value.settings?.friendsLetter == true) add(MailLetter.FriendsExist)
            account?.passwordLinkUsedAt?.let { add(MailLetter.PasswordLinkUsed(it)) }
            instanceKeyLetter()?.let(::add)
        }
        val ids = letters.mapTo(mutableSetOf()) { it.id }
        firstSeen.keys.retainAll(ids)
        val now = clock.now()
        mutableState.value = LettersState(
            loading = stored.loading,
            letters = letters.sortedBy { letter -> letter.receivedAt ?: firstSeen.getOrPut(letter.id) { now } },
            readIds = opened.ids intersect ids,
            busyIds = busyIds,
            isComplete = hasAsked && stored.friends != null,
            problem = problem,
        )
    }

    private fun instanceKeyLetter(): MailLetter.InstanceKey? {
        val settings = settings.state.value.value ?: return null
        val isBackupMissing = settings.key?.backupConfirmed == false
        return if (isBackupMissing || settings.ownKeyRejected) MailLetter.InstanceKey(isBackupMissing, settings.ownKeyRejected) else null
    }

    companion object {
        val INTERVAL: Duration = 5.minutes

        /** The shortest time between two requests of this view model. */
        val MIN_GAP: Duration = 10.seconds
    }
}
