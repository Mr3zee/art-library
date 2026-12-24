package io.github.mr3zee.artlibrary.client.session

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.Invite
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.MessageProblem
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.toMessageProblem
import io.github.mr3zee.artlibrary.domain.AccountLimits
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.ValidationError
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateDisplayName
import io.github.mr3zee.artlibrary.domain.validatePassword
import io.github.mr3zee.artlibrary.domain.validateUserName
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * @property isBusy the card asks the gateway for the session, signs out, or creates an invite
 * @property form the side of the card that the user fills in, or `null`. Without a session, there is always a form after
 * the first check.
 * @property registerRefusal the reason why the user can't register, or `null`
 * @property needsInvite a registration needs an invite code
 * @property canInvite the account is the administrator
 * @property invite the last invite that the administrator created, until [ReaderCardViewModel.forgetInvite]
 * @property note a text about the last success
 * @property problem the reason why an action without a form failed
 */
data class ReaderCardState(
    val phase: SessionPhase = SessionPhase.Unknown,
    val instance: InstanceInfo? = null,
    val isBusy: Boolean = false,
    val form: ReaderForm? = null,
    val registerRefusal: Message? = null,
    val needsInvite: Boolean = false,
    val canInvite: Boolean = false,
    val invite: Invite? = null,
    val note: Message? = null,
    val problem: MessageProblem? = null,
)

/**
 * @property fields in the order of the card
 * @property problems the problems of the fields that the user left, and the problems that the server found
 */
data class ReaderForm(
    val kind: ReaderFormKind,
    val fields: List<ReaderField>,
    val texts: Map<ReaderField, String> = emptyMap(),
    val problems: Map<ReaderField, Message> = emptyMap(),
    val isSending: Boolean = false,
    val problem: MessageProblem? = null,
) {
    /** Without the texts, because they have a password. */
    override fun toString(): String = "ReaderForm(kind=$kind, problems=$problems, isSending=$isSending, problem=$problem)"
}

enum class ReaderFormKind { SIGN_IN, REGISTER, DISPLAY_NAME, PASSWORD }

enum class ReaderField { USER_NAME, PASSWORD, DISPLAY_NAME, INVITE_CODE, CURRENT_PASSWORD, NEW_PASSWORD }

/** The reader card at the front desk: the session, the account, and the invites of the administrator. */
class ReaderCardViewModel(
    private val session: SessionStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<ReaderCardState>(ReaderCardState(), dispatcher) {
    /** The account and the new display name when the session ended before the user saved the name. */
    private var interruptedName: Pair<String, String>? = null

    override fun onFirstSubscribe() {
        scope.launch { session.state.collect { follow(it) } }
        checkSession()
    }

    /**
     * Takes the state of the session. The collector can run later than the code after a call of [session], so this code
     * calls the function too.
     */
    private fun follow(next: SessionState = session.state.value) {
        val before = state.value
        val instance = next.instance
        val phase = next.phase
        val isFirstRun = phase == SessionPhase.FirstRun
        val mode = instance?.registrationMode
        val changed = before.copy(
            phase = phase,
            instance = instance,
            registerRefusal = if (mode == RegistrationMode.CLOSED && !isFirstRun) ClientMessages.cardRegistrationClosed() else null,
            needsInvite = mode == RegistrationMode.INVITE && !isFirstRun,
            canInvite = (phase as? SessionPhase.SignedIn)?.account?.role == AccountRole.ADMINISTRATOR,
        )
        val isSameReader = (phase as? SessionPhase.SignedIn)?.account?.id == (before.phase as? SessionPhase.SignedIn)?.account?.id
        if (phase::class == before.phase::class && isSameReader) {
            mutableState.value = changed
            return
        }
        val typedName = before.form?.takeIf { it.kind == ReaderFormKind.DISPLAY_NAME }?.texts?.get(ReaderField.DISPLAY_NAME)
        val form = when (phase) {
            SessionPhase.Unknown -> null
            SessionPhase.FirstRun -> changed.newForm(ReaderFormKind.REGISTER)
            is SessionPhase.SignedOut -> {
                val expired = phase.expired
                interruptedName = if (expired != null && typedName != null) expired.id to typedName else null
                changed.newForm(ReaderFormKind.SIGN_IN)
                    .copy(texts = expired?.let { mapOf(ReaderField.USER_NAME to it.userName) }.orEmpty())
            }

            is SessionPhase.SignedIn -> interruptedName?.takeIf { it.first == phase.account.id }?.let { (_, name) ->
                changed.newForm(ReaderFormKind.DISPLAY_NAME).copy(texts = mapOf(ReaderField.DISPLAY_NAME to name))
            }
        }
        if (phase is SessionPhase.SignedIn) interruptedName = null
        val isSwitch = phase is SessionPhase.SignedIn && before.phase is SessionPhase.SignedIn
        val note = if (isSwitch) ClientMessages.cardOtherReader() else null
        mutableState.value = changed.copy(form = form, invite = null, note = note, problem = null)
    }

    /**
     * Asks the gateway for the session. Call it after the gateway didn't answer, and each time the app becomes visible
     * again: the reader can sign in or out in another tab, and change the library on another device. When the phase is known, the
     * check runs in the background: the form stays, and a failure changes nothing.
     */
    fun checkSession() {
        if (state.value.phase == SessionPhase.Unknown) {
            perform { session.check() }
            return
        }
        scope.launch {
            try {
                session.check()
            } catch (_: GatewayException) {
                // The next call of the app shows the problem.
            }
            follow()
            session.library.catchUp()
        }
    }

    /** Turns the card to another form. Without a session, only sign-in and registration are possible. */
    fun openForm(kind: ReaderFormKind) {
        val state = state.value
        if (state.form?.isSending == true) return
        val isPossible = when (kind) {
            ReaderFormKind.SIGN_IN -> state.phase is SessionPhase.SignedOut
            ReaderFormKind.REGISTER ->
                state.phase == SessionPhase.FirstRun || state.phase is SessionPhase.SignedOut && state.registerRefusal == null

            ReaderFormKind.DISPLAY_NAME, ReaderFormKind.PASSWORD -> state.phase is SessionPhase.SignedIn
        }
        if (!isPossible) return refuse(state.registerRefusal ?: ClientMessages.cardFormNotPossible())
        if (state.form?.kind == kind) return
        // The user can type the name first and then see that this is the wrong form.
        val userName = state.form?.texts?.get(ReaderField.USER_NAME)
        val account = (state.phase as? SessionPhase.SignedIn)?.account
        val texts = buildMap {
            if (account == null && userName != null) put(ReaderField.USER_NAME, userName)
            if (account != null && kind == ReaderFormKind.DISPLAY_NAME) put(ReaderField.DISPLAY_NAME, account.displayName)
        }
        update { it.copy(form = it.newForm(kind).copy(texts = texts), note = null, problem = null) }
    }

    /** Closes the form for the name or for the password of the account. */
    fun closeForm() {
        val form = state.value.form ?: return
        if (!form.isSending && state.value.phase is SessionPhase.SignedIn) update { it.copy(form = null) }
    }

    fun type(field: ReaderField, text: String) {
        val form = editableForm(field) ?: return
        // A new text can solve the problem. The check runs again at the end of the field.
        update { it.copy(form = form.copy(texts = form.texts + (field to text), problems = form.problems - field)) }
    }

    /** The user left a field, so the state can show a problem with it. */
    fun finishField(field: ReaderField) {
        // The field also loses the focus when the form closes or turns after it was sent.
        val form = state.value.form?.takeIf { !it.isSending && field in it.fields } ?: return
        if (form.texts[field].isNullOrEmpty()) return
        val problem = form.problemOf(field) ?: return
        update { it.copy(form = form.copy(problems = form.problems + (field to problem))) }
    }

    /** Sends the form. */
    fun submit() {
        val form = state.value.form ?: return refuse(ClientMessages.cardNoForm())
        if (form.isSending) return
        val problems = form.fields.mapNotNull { field -> form.problemOf(field)?.let { field to it } }.toMap()
        if (problems.isNotEmpty()) {
            update { it.copy(form = form.copy(problems = problems)) }
            return
        }
        update { it.copy(form = form.copy(problems = emptyMap(), isSending = true, problem = null), note = null, problem = null) }
        scope.launch {
            try {
                send(form)
                follow()
                // A form that starts or ends a session disappears with the phase.
                val note = when (form.kind) {
                    ReaderFormKind.DISPLAY_NAME -> ClientMessages.cardNameChanged()
                    ReaderFormKind.PASSWORD -> ClientMessages.cardPasswordChanged()
                    ReaderFormKind.SIGN_IN, ReaderFormKind.REGISTER -> null
                }
                if (note != null) update { it.copy(form = null, note = note) }
            } catch (e: GatewayException) {
                follow()
                showFailure(form, e)
            }
        }
    }

    private suspend fun send(form: ReaderForm) {
        when (form.kind) {
            ReaderFormKind.SIGN_IN -> session.signIn(
                // All user names are lowercase, and a phone starts a text with a capital letter.
                LoginRequest(form.text(ReaderField.USER_NAME).trim().lowercase(), form.text(ReaderField.PASSWORD)),
            )

            ReaderFormKind.REGISTER -> session.register(
                RegisterRequest(
                    userName = form.text(ReaderField.USER_NAME),
                    password = form.text(ReaderField.PASSWORD),
                    displayName = form.text(ReaderField.DISPLAY_NAME).trim(),
                    inviteCode = optionalText(form.text(ReaderField.INVITE_CODE)),
                ),
            )

            ReaderFormKind.DISPLAY_NAME -> session.changeName(form.text(ReaderField.DISPLAY_NAME).trim())
            ReaderFormKind.PASSWORD -> session.changePassword(
                ChangePasswordRequest(form.text(ReaderField.CURRENT_PASSWORD), form.text(ReaderField.NEW_PASSWORD)),
            )
        }
    }

    private suspend fun showFailure(form: ReaderForm, e: GatewayException) {
        // The end of the session has turned the card already.
        if (state.value.form?.kind != form.kind) return
        fun show(problem: MessageProblem, texts: Map<ReaderField, String> = form.texts) =
            update { it.copy(form = form.copy(texts = texts, problem = problem)) }

        fun show(field: ReaderField, message: Message) =
            update { it.copy(form = form.copy(problems = mapOf(field to message))) }

        when (val code = e.error?.code) {
            ApiErrorCode.INVALID_CREDENTIALS -> show(
                MessageProblem(ProblemKind.REJECTED, ClientMessages.cardWrongCredentials()),
                texts = form.texts - ReaderField.PASSWORD,
            )

            ApiErrorCode.USER_NAME_TAKEN -> show(ReaderField.USER_NAME, ClientMessages.cardNameTaken())
            ApiErrorCode.WRONG_PASSWORD -> show(ReaderField.CURRENT_PASSWORD, ClientMessages.cardWrongPassword())
            ApiErrorCode.TOO_MANY_REQUESTS -> {
                val text = if (form.kind == ReaderFormKind.REGISTER) ClientMessages.cardTooManyRegistrations() else ClientMessages.cardTooManyAttempts()
                show(MessageProblem(ProblemKind.TOO_MANY_REQUESTS, text))
            }

            // The mode of the instance changed after the card asked for it, so the form can need another field.
            ApiErrorCode.INVALID_INVITE, ApiErrorCode.REGISTRATION_CLOSED -> {
                val isInvite = code == ApiErrorCode.INVALID_INVITE
                try {
                    session.check()
                } catch (_: GatewayException) {
                    // The card keeps the old mode.
                }
                follow()
                val refusal = MessageProblem(ProblemKind.REJECTED, if (isInvite) ClientMessages.cardWrongInvite() else ClientMessages.cardRegistrationClosed())
                if (state.value.form?.kind != form.kind) {
                    // Somebody else created the first account, and the card shows the sign-in form now.
                    update { it.copy(problem = refusal) }
                    return
                }
                val fields = state.value.newForm(form.kind).fields
                if (isInvite && ReaderField.INVITE_CODE in fields) {
                    val text = if (ReaderField.INVITE_CODE in form.fields) ClientMessages.cardWrongInvite() else ClientMessages.cardWriteInvite()
                    update { it.copy(form = form.copy(fields = fields, problems = mapOf(ReaderField.INVITE_CODE to text))) }
                } else show(refusal)
            }

            else -> show(
                when {
                    !e.isResultUnknown -> e.toMessageProblem()
                    form.kind == ReaderFormKind.REGISTER -> MessageProblem(ProblemKind.UNCONFIRMED, ClientMessages.cardAccountUnconfirmed())
                    form.kind == ReaderFormKind.PASSWORD -> MessageProblem(ProblemKind.UNCONFIRMED, ClientMessages.cardPasswordUnconfirmed())
                    else -> e.toMessageProblem()
                },
            )
        }
    }

    /** Signs out. The library and the drafts of the account disappear from this device. */
    fun signOut() {
        if (state.value.phase is SessionPhase.SignedIn) perform { session.signOut() }
    }

    /** Creates an invite. Only the administrator can do it. */
    fun createInvite() {
        if (!state.value.canInvite) return refuse(ClientMessages.cardOnlyAdministrator())
        perform {
            val invite = session.createInvite()
            update { it.copy(invite = invite) }
        }
    }

    /** Hides the code. The invite stays valid. */
    fun forgetInvite() {
        update { it.copy(invite = null) }
    }

    fun dismissProblem() {
        update { it.copy(note = null, problem = null, form = it.form?.copy(problem = null)) }
    }

    private fun perform(action: suspend () -> Unit) {
        if (state.value.isBusy) return
        update { it.copy(isBusy = true, note = null, problem = null) }
        scope.launch {
            val problem = try {
                action()
                null
            } catch (e: GatewayException) {
                // After the end of the session, the card shows the sign-in form.
                e.toMessageProblem().takeIf { it.kind != ProblemKind.SIGNED_OUT && e.message != Messages.OTHER_READER }
            }
            follow()
            update { it.copy(isBusy = false, problem = problem) }
        }
    }

    private fun editableForm(field: ReaderField): ReaderForm? {
        val form = state.value.form
        if (form == null || field !in form.fields) refuse(ClientMessages.cardNoForm())
        return form?.takeIf { !it.isSending && field in it.fields }
    }

    /** Shows the reason why an action isn't possible. */
    private fun refuse(reason: Message) {
        update { it.copy(problem = MessageProblem(ProblemKind.REJECTED, reason)) }
    }

    private fun update(change: (ReaderCardState) -> ReaderCardState) {
        mutableState.value = change(state.value)
    }
}

private fun ReaderCardState.newForm(kind: ReaderFormKind) = ReaderForm(
    kind = kind,
    fields = when (kind) {
        ReaderFormKind.SIGN_IN -> listOf(ReaderField.USER_NAME, ReaderField.PASSWORD)
        ReaderFormKind.REGISTER -> listOfNotNull(
            ReaderField.USER_NAME,
            ReaderField.DISPLAY_NAME,
            ReaderField.PASSWORD,
            ReaderField.INVITE_CODE.takeIf { needsInvite },
        )

        ReaderFormKind.DISPLAY_NAME -> listOf(ReaderField.DISPLAY_NAME)
        ReaderFormKind.PASSWORD -> listOf(ReaderField.CURRENT_PASSWORD, ReaderField.NEW_PASSWORD)
    },
)

private fun ReaderForm.text(field: ReaderField): String = texts[field].orEmpty()

private fun ReaderForm.problemOf(field: ReaderField): Message? {
    val text = text(field)
    // A sign-in doesn't check the limits, because they can change after the registration.
    val isRegistration = kind == ReaderFormKind.REGISTER
    val result = when (field) {
        ReaderField.USER_NAME -> if (isRegistration) validateUserName(text) else return ClientMessages.cardWriteUserName().takeIf { text.isBlank() }
        ReaderField.PASSWORD -> if (isRegistration) validatePassword(text) else return ClientMessages.cardWritePassword().takeIf { text.isEmpty() }
        ReaderField.NEW_PASSWORD -> validatePassword(text)
        ReaderField.CURRENT_PASSWORD -> return ClientMessages.cardWritePassword().takeIf { text.isEmpty() }
        ReaderField.DISPLAY_NAME -> validateDisplayName(text)
        ReaderField.INVITE_CODE -> return ClientMessages.cardWriteInvite().takeIf { text.isBlank() }
    }
    return (result as? Validation.Invalid)?.let { messageOf(field, it.error) }
}

private fun messageOf(field: ReaderField, error: ValidationError): Message = when (field) {
    ReaderField.USER_NAME -> when (error) {
        ValidationError.TOO_SHORT -> ClientMessages.cardUserNameTooShort(AccountLimits.USER_NAME_MIN_LENGTH)
        ValidationError.TOO_LONG -> ClientMessages.cardUserNameTooLong(AccountLimits.USER_NAME_MAX_LENGTH)
        else -> ClientMessages.cardUserNameWrongCharacter()
    }

    ReaderField.DISPLAY_NAME -> when (error) {
        ValidationError.TOO_SHORT -> ClientMessages.cardDisplayNameEmpty()
        ValidationError.TOO_LONG -> ClientMessages.cardDisplayNameTooLong(AccountLimits.DISPLAY_NAME_MAX_LENGTH)
        else -> ClientMessages.cardDisplayNameWrongCharacter()
    }

    else -> when (error) {
        ValidationError.TOO_LONG -> ClientMessages.cardPasswordTooLong(AccountLimits.PASSWORD_MAX_LENGTH)
        else -> ClientMessages.cardPasswordTooShort(AccountLimits.PASSWORD_MIN_LENGTH)
    }
}
