package io.github.mr3zee.artlibrary.client.session

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.auth.AuthApi
import io.github.mr3zee.artlibrary.client.books.CardCatalogViewModel
import io.github.mr3zee.artlibrary.client.library.BookcaseViewModel
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.library.OpenBookViewModel
import io.github.mr3zee.artlibrary.client.library.ShelvesViewModel
import io.github.mr3zee.artlibrary.client.library.removeWithSlip
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.memory.MemorySeed
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.client.unreadable
import io.github.mr3zee.artlibrary.domain.DateOrder
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val USER = InMemoryGateway.DEMO_USER_NAME
private const val PASSWORD = InMemoryGateway.DEMO_PASSWORD

@OptIn(ExperimentalCoroutinesApi::class)
class ReaderCardViewModelTest {
    private inner class Desk(scope: TestScope, val server: InMemoryGateway = InMemoryGateway(signedIn = false)) {
        val dispatcher = UnconfinedTestDispatcher(scope.testScheduler)
        val api = FaultyGateway(server)
        val session = SessionStore(api, dispatcher)
        val model = ReaderCardViewModel(session, dispatcher)
        val state get() = model.state.value
        val form get() = state.form
        val library get() = session.library.state.value.library

        fun start() = apply { model.subscribe {} }

        fun fill(vararg texts: Pair<ReaderField, String>) {
            for ((field, text) in texts) model.type(field, text)
        }

        fun signIn(userName: String = USER, password: String = PASSWORD) {
            fill(ReaderField.USER_NAME to userName, ReaderField.PASSWORD to password)
            model.submit()
        }

        fun register(userName: String, invite: String? = null) {
            model.openForm(ReaderFormKind.REGISTER)
            fill(
                ReaderField.USER_NAME to userName,
                ReaderField.DISPLAY_NAME to "Name of $userName",
                ReaderField.PASSWORD to "long password",
            )
            invite?.let { fill(ReaderField.INVITE_CODE to it) }
            model.submit()
        }
    }

    private fun Desk.account() = assertIs<SessionPhase.SignedIn>(state.phase).account

    @Test
    fun startsNoWorkBeforeTheFirstSubscription() = runTest {
        val desk = Desk(this)
        assertEquals(SessionPhase.Unknown, desk.state.phase)
        assertEquals(emptyList(), desk.api.calls)
    }

    @Test
    fun findsASession() = runTest {
        val desk = Desk(this, InMemoryGateway()).start()
        assertEquals(USER, desk.account().userName)
        assertEquals("Demo library", desk.state.instance?.name)
        assertNull(desk.form)
        assertTrue(desk.state.canInvite)
        assertFalse(desk.state.isBusy)
        assertNotNull(desk.library)
    }

    @Test
    fun signsIn() = runTest {
        val desk = Desk(this).start()
        assertEquals(SessionPhase.SignedOut(), desk.state.phase)
        assertEquals(ReaderFormKind.SIGN_IN, desk.form?.kind)
        desk.model.submit()
        assertEquals(mapOf(ReaderField.USER_NAME to ClientMessages.cardWriteUserName(), ReaderField.PASSWORD to ClientMessages.cardWritePassword()), desk.form?.problems)
        val gate = desk.api.stop("login")
        desk.signIn(userName = " Reader ")
        assertTrue(desk.form!!.isSending)
        desk.model.submit()
        desk.model.type(ReaderField.PASSWORD, "x")
        desk.model.openForm(ReaderFormKind.REGISTER)
        gate.complete(Unit)
        assertEquals(USER, desk.account().userName)
        assertNull(desk.form)
        assertEquals(1, desk.api.count("login"))
        assertEquals(40, desk.library?.items?.size)
    }

    @Test
    fun aWrongNameAndAWrongPasswordHaveTheSameText() = runTest {
        val desk = Desk(this).start()
        for (reason in listOf("There is no reader with this name.", "The password is wrong.")) {
            desk.api.reject("login", GatewayException(reason, 401, ApiError(ApiErrorCode.INVALID_CREDENTIALS, reason)))
            desk.signIn()
            assertEquals(ClientMessages.cardWrongCredentials(), desk.form?.problem?.message)
        }
    }

    @Test
    fun showsAFailedSignIn() = runTest {
        val desk = Desk(this).start()
        desk.signIn(password = "wrong")
        assertEquals(ClientMessages.cardWrongCredentials(), desk.form?.problem?.message)
        assertEquals(mapOf(ReaderField.USER_NAME to USER), desk.form?.texts)
        assertEquals(SessionPhase.SignedOut(), desk.state.phase)

        val cases = listOf(
            apiError(429, ApiErrorCode.TOO_MANY_REQUESTS) to ProblemKind.TOO_MANY_REQUESTS,
            apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE) to ProblemKind.UNAVAILABLE,
            noConnection to ProblemKind.NO_CONNECTION,
        )
        for ((error, kind) in cases) {
            desk.api.reject("login", error)
            desk.signIn()
            assertEquals(kind, desk.form?.problem?.kind)
            assertEquals(PASSWORD, desk.form?.texts?.get(ReaderField.PASSWORD))
            if (kind == ProblemKind.TOO_MANY_REQUESTS) assertEquals(ClientMessages.cardTooManyAttempts(), desk.form?.problem?.message)
        }
        desk.model.dismissProblem()
        assertNull(desk.form?.problem)
        // The gateway started the session, but its answer is lost.
        desk.api.lose("login", unreadable)
        desk.signIn()
        assertEquals(USER, desk.account().userName)
    }

    @Test
    fun aFormDoesNotPrintAPassword() = runTest {
        val desk = Desk(this).start()
        desk.fill(ReaderField.PASSWORD to "secret text")
        assertFalse("secret text" in desk.state.toString())
    }

    @Test
    fun createsTheFirstAccount() = runTest {
        for (mode in RegistrationMode.entries) {
            val desk = Desk(this, InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode)).start()
            assertEquals(SessionPhase.FirstRun, desk.state.phase)
            assertEquals(ReaderFormKind.REGISTER, desk.form?.kind)
            assertEquals(listOf(ReaderField.USER_NAME, ReaderField.DISPLAY_NAME, ReaderField.PASSWORD), desk.form?.fields)
            assertNull(desk.state.registerRefusal)
            desk.model.openForm(ReaderFormKind.SIGN_IN)
            assertEquals(ReaderFormKind.REGISTER, desk.form?.kind)
            desk.register("ann")
            assertEquals("Name of ann", desk.account().displayName)
            assertTrue(desk.state.canInvite)
            assertEquals(1, desk.library?.shelves?.size)
            desk.model.signOut()
            assertEquals(SessionPhase.SignedOut(), desk.state.phase)
        }
    }

    @Test
    fun checksARegistration() = runTest {
        val desk = Desk(this).start()
        desk.model.openForm(ReaderFormKind.REGISTER)
        desk.model.finishField(ReaderField.USER_NAME)
        assertEquals(emptyMap(), desk.form?.problems)
        desk.fill(ReaderField.USER_NAME to "Ann")
        desk.model.finishField(ReaderField.USER_NAME)
        assertEquals(setOf(ReaderField.USER_NAME), desk.form?.problems?.keys)
        desk.fill(ReaderField.USER_NAME to "ann", ReaderField.PASSWORD to "short", ReaderField.INVITE_CODE to "x")
        assertEquals(emptyMap(), desk.form?.problems)
        desk.model.submit()
        assertEquals(setOf(ReaderField.PASSWORD, ReaderField.DISPLAY_NAME), desk.form?.problems?.keys)
        assertEquals(0, desk.api.count("register"))

        desk.register(USER)
        assertEquals(mapOf(ReaderField.USER_NAME to ClientMessages.cardNameTaken()), desk.form?.problems)
        desk.api.reject("register", apiError(429, ApiErrorCode.TOO_MANY_REQUESTS))
        desk.register("ann")
        assertEquals(ClientMessages.cardTooManyRegistrations(), desk.form?.problem?.message)
        desk.api.reject("register", noConnection)
        desk.model.submit()
        assertEquals(ClientMessages.cardAccountUnconfirmed(), desk.form?.problem?.message)
        desk.api.lose("register")
        desk.model.submit()
        assertEquals("ann", desk.account().userName)
        assertFalse(desk.state.canInvite)
    }

    @Test
    fun registersWithAnInvite() = runTest {
        val desk = Desk(this, InMemoryGateway(registrationMode = RegistrationMode.INVITE)).start()
        desk.model.createInvite()
        val code = desk.state.invite!!.code
        desk.model.forgetInvite()
        assertNull(desk.state.invite)
        desk.model.signOut()
        assertTrue(desk.state.needsInvite)
        desk.register("ann")
        assertEquals(mapOf(ReaderField.INVITE_CODE to ClientMessages.cardWriteInvite()), desk.form?.problems)
        desk.register("ann", "wrong")
        assertEquals(mapOf(ReaderField.INVITE_CODE to ClientMessages.cardWrongInvite()), desk.form?.problems)
        desk.register("ann", " $code ")
        assertEquals("ann", desk.account().userName)
        desk.model.createInvite()
        assertNull(desk.state.invite)
        assertEquals(1, desk.api.count("createInvite"))
    }

    @Test
    fun aClosedInstanceHasNoRegistration() = runTest {
        val desk = Desk(this, InMemoryGateway(signedIn = false, registrationMode = RegistrationMode.CLOSED)).start()
        assertEquals(ClientMessages.cardRegistrationClosed(), desk.state.registerRefusal)
        desk.model.openForm(ReaderFormKind.REGISTER)
        assertEquals(ReaderFormKind.SIGN_IN, desk.form?.kind)
    }

    /** Another person creates the first account while the card shows the first run. */
    @Test
    fun theFirstRunEndsOnAnotherDevice() = runTest {
        val server = InMemoryGateway(MemorySeed.EMPTY, registrationMode = RegistrationMode.CLOSED)
        val desk = Desk(this, server).start()
        server.auth.register(RegisterRequest("bob", "long password", "Bob"))
        server.auth.logout()
        desk.register("ann")
        assertEquals(SessionPhase.SignedOut(), desk.state.phase)
        assertEquals(ReaderFormKind.SIGN_IN, desk.form?.kind)
        assertEquals(ClientMessages.cardRegistrationClosed(), desk.state.problem?.message)
    }

    @Test
    fun triesAgainWhenTheGatewayDoesNotAnswer() = runTest {
        val desk = Desk(this)
        desk.api.reject("me", noConnection)
        desk.start()
        assertEquals(SessionPhase.Unknown, desk.state.phase)
        assertEquals(ProblemKind.NO_CONNECTION, desk.state.problem?.kind)
        assertFalse(desk.state.isBusy)
        desk.api.reject("instance", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        desk.model.checkSession()
        assertEquals(SessionPhase.Unknown, desk.state.phase)
        assertEquals(ProblemKind.UNAVAILABLE, desk.state.problem?.kind)
        desk.model.checkSession()
        assertEquals(SessionPhase.SignedOut(), desk.state.phase)
        assertNull(desk.state.problem)
    }

    @Test
    fun aRoomWithoutASessionLoadsAfterTheSignIn() = runTest {
        val desk = Desk(this)
        val bookcase = BookcaseViewModel(desk.session.library, desk.dispatcher).apply { subscribe {} }
        assertIs<Loading.Failed>(bookcase.state.value.loading)
        desk.start()
        assertEquals(Loading.NotStarted, bookcase.state.value.loading)
        desk.signIn()
        assertEquals(3, bookcase.state.value.shelves.size)
        desk.model.signOut()
        assertEquals(emptyList(), bookcase.state.value.shelves)
        assertEquals(emptyList(), bookcase.state.value.cart.books)
        assertNull(desk.library)
    }

    @Test
    fun signOutSendsTheLastRemoval() = runTest {
        val desk = Desk(this, InMemoryGateway()).start()
        desk.session.undo.removeWithSlip(desk.library!!.cart[0])
        desk.model.signOut()
        assertEquals(listOf("removeItem", "logout"), desk.api.calls.takeLast(2))
        assertNull(desk.session.undo.state.value.slip)
        desk.signIn()
        assertEquals(39, desk.library?.items?.size)
    }

    @Test
    fun aFailedSignOutKeepsTheSession() = runTest {
        val desk = Desk(this, InMemoryGateway()).start()
        desk.api.reject("logout", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        desk.model.signOut()
        assertEquals(USER, desk.account().userName)
        assertNotNull(desk.library)
        assertEquals(ProblemKind.UNAVAILABLE, desk.state.problem?.kind)
    }

    @Test
    fun changesTheName() = runTest {
        val desk = Desk(this, InMemoryGateway()).start()
        desk.model.openForm(ReaderFormKind.DISPLAY_NAME)
        assertEquals("Demo Reader", desk.form?.texts?.get(ReaderField.DISPLAY_NAME))
        desk.fill(ReaderField.DISPLAY_NAME to " ")
        desk.model.submit()
        assertNotNull(desk.form?.problems?.get(ReaderField.DISPLAY_NAME))
        desk.fill(ReaderField.DISPLAY_NAME to " Ann ")
        desk.api.reject("updateProfile", noConnection)
        desk.model.submit()
        assertEquals(ProblemKind.NO_CONNECTION, desk.form?.problem?.kind)
        desk.api.lose("updateProfile")
        desk.model.submit()
        assertEquals("Ann", desk.account().displayName)
        assertNull(desk.form)
        assertEquals(ClientMessages.cardNameChanged(), desk.state.note)
        desk.model.openForm(ReaderFormKind.SIGN_IN)
        assertNull(desk.form)
        // A new name doesn't load the library again.
        assertEquals(1, desk.api.count("getLibrary"))
    }

    @Test
    fun changesThePassword() = runTest {
        val desk = Desk(this, InMemoryGateway()).start()
        fun send(current: String, new: String) {
            desk.model.openForm(ReaderFormKind.PASSWORD)
            desk.fill(ReaderField.CURRENT_PASSWORD to current, ReaderField.NEW_PASSWORD to new)
            desk.model.submit()
        }
        send("", "short")
        assertEquals(setOf(ReaderField.CURRENT_PASSWORD, ReaderField.NEW_PASSWORD), desk.form?.problems?.keys)
        send("wrong", "a new password")
        assertEquals(mapOf(ReaderField.CURRENT_PASSWORD to ClientMessages.cardWrongPassword()), desk.form?.problems)
        assertIs<SessionPhase.SignedIn>(desk.state.phase)
        desk.api.reject("changePassword", apiError(429, ApiErrorCode.TOO_MANY_REQUESTS))
        send(PASSWORD, "a new password")
        assertEquals(ProblemKind.TOO_MANY_REQUESTS, desk.form?.problem?.kind)
        desk.api.reject("changePassword", noConnection)
        send(PASSWORD, "a new password")
        assertEquals(ClientMessages.cardPasswordUnconfirmed(), desk.form?.problem?.message)
        send(PASSWORD, "a new password")
        assertEquals(ClientMessages.cardPasswordChanged(), desk.state.note)
        assertNull(desk.form)
        desk.model.openForm(ReaderFormKind.PASSWORD)
        assertEquals(emptyMap(), desk.form?.texts)
        desk.model.closeForm()
        assertNull(desk.form)
    }

    @Test
    fun showsAFailedInvite() = runTest {
        val desk = Desk(this, InMemoryGateway()).start()
        desk.api.reject("createInvite", noConnection)
        desk.model.createInvite()
        assertNull(desk.state.invite)
        assertEquals(ProblemKind.NO_CONNECTION, desk.state.problem?.kind)
        assertFalse(desk.state.isBusy)
    }

    /** The session ends while the user writes. After the sign-in, the text is there. */
    @Test
    fun theEndOfTheSessionKeepsTheDrafts() = runTest {
        val desk = Desk(this, InMemoryGateway()).start()
        val session = desk.session
        val open = OpenBookViewModel(session.library, session.undo, session.drafts, DateOrder.DAY_FIRST, session.api.sharing, desk.dispatcher).apply { subscribe {} }
        val catalog = CardCatalogViewModel(session.api.books, session.library, session.undo, session.drafts, DateOrder.DAY_FIRST, desk.dispatcher).apply { subscribe {} }
        val shelves = ShelvesViewModel(session.library, session.undo, session.drafts, desk.dispatcher).apply { subscribe {} }
        val book = desk.library!!.shelves[0].itemIds[0]
        val otherBook = desk.library!!.shelves[0].itemIds[1]
        open.pullOut(book)
        open.writeEntry()
        open.typeDate("2015")
        open.typeReview("A long review")
        catalog.type("roald dahl")
        catalog.writeByHand()
        shelves.addShelf()
        shelves.typeLabel("New")
        session.undo.removeWithSlip(otherBook)

        desk.server.auth.logout()
        open.saveEntry()
        assertEquals(USER, assertIs<SessionPhase.SignedOut>(desk.state.phase).expired?.userName)
        assertEquals(USER, desk.form?.texts?.get(ReaderField.USER_NAME))
        assertNull(desk.library)
        assertNull(open.state.value.book)
        assertEquals(emptyList(), shelves.state.value.labels)
        assertNull(session.undo.state.value.slip)
        assertEquals(Messages.REMOVAL_LOST, session.undo.state.value.problem?.text)

        desk.signIn()
        open.pullOut(book)
        assertEquals("A long review", open.state.value.entry?.review)
        assertFalse(open.state.value.entry!!.isSaving)
        assertEquals("roald dahl", catalog.state.value.text)
        assertNotNull(catalog.state.value.manual)
        assertEquals("New", shelves.state.value.draft?.text)
        // The server never got the removal.
        assertTrue(desk.library!!.items.any { it.id == otherBook })
        open.saveEntry()
        assertNull(open.state.value.entry)

        // Another reader must not see the texts.
        open.writeEntry()
        open.typeReview("Private")
        desk.model.signOut()
        desk.register("ann")
        assertEquals("", catalog.state.value.text)
        assertNull(catalog.state.value.manual)
        assertNull(shelves.state.value.draft)
        assertTrue(session.drafts.reads.isEmpty())
    }

    @Test
    fun anotherAccountAfterTheEndOfTheSessionGetsNoDrafts() = runTest {
        val desk = Desk(this, InMemoryGateway()).start()
        val session = desk.session
        val catalog = CardCatalogViewModel(session.api.books, session.library, session.undo, session.drafts, DateOrder.DAY_FIRST, desk.dispatcher).apply { subscribe {} }
        catalog.type("9780142410370")
        catalog.submit()
        desk.server.auth.logout()
        catalog.placeOnCart()
        assertIs<SessionPhase.SignedOut>(desk.state.phase)
        assertEquals(ProblemKind.SIGNED_OUT, catalog.state.value.inHand?.problem?.kind)
        desk.register("ann")
        assertEquals("", catalog.state.value.text)
        assertNull(catalog.state.value.inHand)
        assertEquals(emptyList(), desk.library?.items)
    }

    @Test
    fun theEndOfTheSessionKeepsTheTypedName() = runTest {
        val desk = Desk(this, InMemoryGateway()).start()
        desk.model.openForm(ReaderFormKind.DISPLAY_NAME)
        desk.fill(ReaderField.DISPLAY_NAME to "New name")
        desk.server.auth.logout()
        desk.model.submit()
        assertEquals(ReaderFormKind.SIGN_IN, desk.form?.kind)
        desk.signIn()
        assertEquals("New name", desk.form?.texts?.get(ReaderField.DISPLAY_NAME))
        desk.model.submit()
        assertEquals("New name", desk.account().displayName)
    }

    /** The answers of calls from the old session come after another account signed in. */
    @Test
    fun oldAnswersDoNotReachTheNextAccount() = runTest {
        val desk = Desk(this, InMemoryGateway()).start()
        val old = desk.library!!
        val load = desk.api.stop("getLibrary")
        val bookcase = BookcaseViewModel(desk.session.library, desk.dispatcher).apply { subscribe {} }
        bookcase.reload()
        bookcase.pickUp(old.cart[0])
        bookcase.carryOver(ItemPlace.OnShelf(old.shelves[0].id), board = 0, offsetMm = 0.0)
        bookcase.drop()
        val lateLookup = desk.api.stop("lookup")
        desk.api.reject("lookup", apiError(401, ApiErrorCode.UNAUTHENTICATED))
        val catalog = CardCatalogViewModel(
            desk.session.api.books, desk.session.library, desk.session.undo, desk.session.drafts,
            DateOrder.DAY_FIRST, desk.dispatcher,
        )
        catalog.type("9780142410370")
        catalog.submit()

        desk.server.auth.logout()
        desk.model.createInvite()
        assertIs<SessionPhase.SignedOut>(desk.state.phase)
        desk.register("ann")
        load.complete(Unit)
        lateLookup.complete(Unit)
        assertEquals("ann", desk.account().userName)
        assertEquals(emptyList(), desk.library?.items)
        assertEquals(0, desk.api.count("moveItem"))
        assertEquals(1, bookcase.state.value.shelves.size)

        desk.model.signOut()
        desk.server.auth.login(LoginRequest(USER, PASSWORD))
        assertEquals(old.cart, desk.server.library.getLibrary().cart)
    }

    /** Another tab of the browser changes the account of the cookie. */
    private suspend fun Desk.switchInAnotherTab() {
        server.auth.register(RegisterRequest("bob", "long password", "Bob"))
    }

    private suspend fun Desk.assertShowsBob() {
        assertEquals("bob", account().userName)
        assertEquals(ClientMessages.cardOtherReader(), state.note)
        assertNull(form)
        assertNull(state.invite)
        assertEquals(emptyList(), library?.items)
        assertEquals(listOf("My books"), server.library.getLibrary().shelves.map { it.name })
        assertEquals(1, server.library.getLibrary().shelves.size)
    }

    @Test
    fun getsTheChangesOfAnotherDeviceWhenTheAppIsVisibleAgain() = runTest {
        val server = InMemoryGateway()
        val desk = Desk(this, server).start()
        val itemId = desk.library!!.cart[0]
        server.library.removeItem(itemId)
        assertTrue(itemId in desk.library!!.cart)
        desk.model.checkSession()
        assertFalse(itemId in desk.library!!.cart)
        assertEquals(server.library.getLibrary(), desk.library)
    }

    @Test
    fun findsAnotherReaderWhenTheAppIsVisibleAgain() = runTest {
        val desk = Desk(this, InMemoryGateway()).start()
        desk.model.createInvite()
        desk.model.openForm(ReaderFormKind.DISPLAY_NAME)
        desk.session.undo.removeWithSlip(desk.library!!.cart[0])
        desk.model.checkSession()
        assertNotNull(desk.form)
        assertNotNull(desk.state.invite)
        desk.api.reject("me", noConnection)
        desk.model.checkSession()
        assertNull(desk.state.problem)
        desk.switchInAnotherTab()
        desk.model.checkSession()
        desk.assertShowsBob()
        assertFalse(desk.state.isBusy)
        assertNull(desk.session.undo.state.value.slip)
        assertNull(desk.session.undo.state.value.problem)
        assertEquals(0, desk.api.count("removeItem"))
    }

    /** Without a check, each call that could change the library of the other reader finds the switch. */
    @Test
    fun noChangeReachesAnotherReader() = runTest {
        val book = "edition-9780142410370"
        val actions = listOf<suspend Desk.() -> Unit>(
            {
                val shelves = ShelvesViewModel(session.library, session.undo, session.drafts, dispatcher).apply { subscribe {} }
                shelves.addShelf()
                shelves.typeLabel("New")
                server.auth.logout()
                switchInAnotherTab()
                shelves.commitLabel()
                assertNull(shelves.state.value.draft)
            },
            {
                val open = OpenBookViewModel(session.library, session.undo, session.drafts, DateOrder.DAY_FIRST, session.api.sharing, dispatcher).apply { subscribe {} }
                open.pullOut(library!!.shelves[0].itemIds[0])
                open.writeStatus()
                open.typeStatusName("New")
                switchInAnotherTab()
                open.saveStatus()
                assertNull(open.state.value.book)
            },
            {
                val open = OpenBookViewModel(session.library, session.undo, session.drafts, DateOrder.DAY_FIRST, session.api.sharing, dispatcher).apply { subscribe {} }
                open.pullOut(library!!.shelves[0].itemIds[0])
                open.writeEntry("2015")
                switchInAnotherTab()
                open.saveEntry()
                assertNull(open.state.value.book)
                assertTrue(session.drafts.reads.isEmpty())
            },
            {
                val catalog = CardCatalogViewModel(session.api.books, session.library, session.undo, session.drafts, DateOrder.DAY_FIRST, dispatcher)
                    .apply { subscribe {} }
                catalog.type("9780142410370")
                catalog.submit()
                assertEquals(book, catalog.state.value.inHand?.edition?.id)
                switchInAnotherTab()
                catalog.placeOnCart()
                assertNull(catalog.state.value.inHand)
            },
            {
                model.openForm(ReaderFormKind.DISPLAY_NAME)
                fill(ReaderField.DISPLAY_NAME to "Wrong name")
                switchInAnotherTab()
                model.submit()
                assertEquals("Bob", account().displayName)
            },
            {
                switchInAnotherTab()
                model.createInvite()
            },
            {
                switchInAnotherTab()
                session.library.refresh()
            },
        )
        for (action in actions) {
            val desk = Desk(this, InMemoryGateway()).start()
            desk.action()
            desk.assertShowsBob()
        }
    }

    @Test
    fun aLateFirstCheckKeepsTheDrafts() = runTest {
        val desk = Desk(this, InMemoryGateway())
        val session = desk.session
        val open = OpenBookViewModel(session.library, session.undo, session.drafts, DateOrder.DAY_FIRST, session.api.sharing, desk.dispatcher).apply { subscribe {} }
        BookcaseViewModel(session.library, desk.dispatcher).subscribe {}
        desk.api.reject("me", noConnection)
        desk.start()
        assertEquals(SessionPhase.Unknown, desk.state.phase)
        open.pullOut(desk.library!!.shelves[0].itemIds[0])
        open.writeEntry("2015")
        open.typeReview("A review")
        desk.model.checkSession()
        assertIs<SessionPhase.SignedIn>(desk.state.phase)
        assertEquals("A review", open.state.value.entry?.review)
        open.typeReview("A longer review")
        open.saveEntry()
        assertNull(open.state.value.entry)
        assertEquals("A longer review", desk.library!!.items.flatMap { it.reads }.single { it.review == "A longer review" }.review)
    }

    @Test
    fun theViewModelsForgetClearedDraftsAtOnce() = runTest {
        val desk = Desk(this, InMemoryGateway()).start()
        val session = desk.session
        val open = OpenBookViewModel(session.library, session.undo, session.drafts, DateOrder.DAY_FIRST, session.api.sharing, desk.dispatcher).apply { subscribe {} }
        open.pullOut(desk.library!!.shelves[0].itemIds[0])
        open.writeEntry("2015")
        session.drafts.clear()
        assertNull(open.state.value.entry)
        open.typeReview("x")
        assertNotNull(open.state.value.problem)
    }

    @Test
    fun anIgnoredActionHasAReason() = runTest {
        val desk = Desk(this, InMemoryGateway()).start()
        val actions = listOf<ReaderCardViewModel.() -> Unit>(
            { type(ReaderField.USER_NAME, "x") }, { submit() },
            { openForm(ReaderFormKind.SIGN_IN) },
        )
        for (action in actions) {
            desk.model.dismissProblem()
            desk.model.action()
            assertNotNull(desk.state.problem)
        }
        desk.model.signOut()
        desk.model.createInvite()
        assertEquals(ClientMessages.cardOnlyAdministrator(), desk.state.problem?.message)
    }

    @Test
    fun leavingAFieldAfterTheFormClosedIsNoProblem() = runTest {
        val desk = Desk(this).start()
        val gate = desk.api.stop("login")
        desk.signIn()
        desk.model.finishField(ReaderField.PASSWORD)
        gate.complete(Unit)
        desk.model.finishField(ReaderField.PASSWORD)
        assertNull(desk.state.problem)
        desk.model.openForm(ReaderFormKind.PASSWORD)
        desk.model.finishField(ReaderField.USER_NAME)
        assertNull(desk.state.problem)
    }

    /** The retry loads the library first. During this load, another account signs in. */
    @Test
    fun aRetryNeverGivesItsTextToTheNextReader() = runTest {
        val retries = listOf<suspend Desk.() -> Unit>(
            {
                val open = OpenBookViewModel(session.library, session.undo, session.drafts, DateOrder.DAY_FIRST, session.api.sharing, dispatcher).apply { subscribe {} }
                open.pullOut(library!!.shelves[0].itemIds[0])
                open.writeEntry("2015")
                loseThenSwitch("addRead") { open.saveEntry() }
            },
            {
                val open = OpenBookViewModel(session.library, session.undo, session.drafts, DateOrder.DAY_FIRST, session.api.sharing, dispatcher).apply { subscribe {} }
                open.pullOut(library!!.shelves[0].itemIds[0])
                open.writeStatus()
                open.typeStatusName("Private")
                loseThenSwitch("createCustomStatus") { open.saveStatus() }
            },
            {
                val shelves = ShelvesViewModel(session.library, session.undo, session.drafts, dispatcher).apply { subscribe {} }
                shelves.addShelf()
                shelves.typeLabel("Private")
                loseThenSwitch("createShelf") { shelves.commitLabel() }
            },
        )
        for (retry in retries) {
            val desk = Desk(this, InMemoryGateway()).start()
            desk.retry()
            desk.assertShowsBob()
            val drafts = desk.session.drafts
            assertTrue(drafts.reads.isEmpty() && drafts.openReads.isEmpty() && drafts.savingReads.isEmpty())
            assertNull(drafts.status)
            assertNull(drafts.label)
            assertNull(drafts.labelAttempt)
            assertNull(drafts.bookProblem)
            assertNull(drafts.shelvesProblem)
        }
    }

    private suspend fun Desk.loseThenSwitch(call: String, save: () -> Unit) {
        api.lose(call)
        api.reject("getLibrary", noConnection)
        save()
        val load = api.stop("getLibrary")
        // The answer is on its way already, so the cancellation comes too late for it.
        api.ignoresCancellation = true
        save()
        switchInAnotherTab()
        model.checkSession()
        load.complete(Unit)
        assertEquals(1, api.count(call))
    }

    /** Without the account check, the client sends nothing, so the user must not hear that the change can be saved. */
    @Test
    fun aFailedAccountCheckSendsNothing() = runTest {
        for (error in listOf(noConnection, apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))) {
            val desk = Desk(this, InMemoryGateway()).start()
            val session = desk.session
            val shelves = ShelvesViewModel(session.library, session.undo, session.drafts, desk.dispatcher).apply { subscribe {} }
            shelves.addShelf()
            shelves.typeLabel("New")
            desk.api.reject("me", error)
            shelves.commitLabel()
            assertEquals(ProblemKind.UNAVAILABLE to Messages.NOT_SENT, shelves.state.value.problem?.let { it.kind to it.text })
            assertEquals("New", shelves.state.value.draft?.text)
            assertNull(session.drafts.labelAttempt)
            assertEquals(0, desk.api.count("createShelf"))
            assertEquals(1, desk.api.count("getLibrary"))

            desk.model.openForm(ReaderFormKind.PASSWORD)
            desk.fill(ReaderField.CURRENT_PASSWORD to PASSWORD, ReaderField.NEW_PASSWORD to "a new password")
            desk.api.reject("me", error)
            desk.model.submit()
            assertEquals(Message.ofText(Messages.NOT_SENT), desk.form?.problem?.message)
            assertEquals(0, desk.api.count("changePassword"))
            desk.model.submit()
            assertEquals(ClientMessages.cardPasswordChanged(), desk.state.note)
        }
    }

    @Test
    fun aLateCheckDoesNotUndoASignOut() = runTest {
        val server = InMemoryGateway()
        val answer = CompletableDeferred<Unit>()
        var isSlow = false
        // The gateway read the session before the sign-out, but its answer comes later.
        val slow = object : GatewayApi by server {
            override val auth = object : AuthApi by server.auth {
                override suspend fun me() = server.auth.me().also { if (isSlow) answer.await() }
            }
        }
        val dispatcher = UnconfinedTestDispatcher(testScheduler)
        val session = SessionStore(slow, dispatcher)
        val model = ReaderCardViewModel(session, dispatcher).apply { subscribe {} }
        isSlow = true
        model.checkSession()
        model.signOut()
        assertEquals(SessionPhase.SignedOut(), model.state.value.phase)
        answer.complete(Unit)
        assertEquals(SessionPhase.SignedOut(), model.state.value.phase)
        assertNull(session.library.state.value.library)
    }

    @Test
    fun aCallAboutFriendsFindsTheEndOfTheSession() = runTest {
        val calls = listOf<suspend GatewayApi.() -> Unit>(
            { friends.getFriends() }, { visits.visit("x") }, { sharing.getSharing() }, { federation.getSettings() },
        )
        for (call in calls) {
            val desk = Desk(this, InMemoryGateway()).start()
            desk.server.auth.logout()
            assertFailsWith<GatewayException> { desk.session.api.call() }
            assertEquals(USER, assertIs<SessionPhase.SignedOut>(desk.state.phase).expired?.userName)
        }
    }
}
