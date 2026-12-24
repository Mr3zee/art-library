package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.federation.friends.AccountDirectory
import io.github.mr3zee.artlibrary.federation.friends.Friends
import io.github.mr3zee.artlibrary.federation.friends.LocalAccount
import io.github.mr3zee.artlibrary.federation.friends.OtherInstances
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.federation.instance.InstanceKeyException
import io.github.mr3zee.artlibrary.federation.instance.InstanceState
import io.github.mr3zee.artlibrary.federation.instance.KeyFile
import io.github.mr3zee.artlibrary.federation.instance.KeyRepair
import io.github.mr3zee.artlibrary.federation.instance.OwnKeys
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.federation.instance.RuleList
import io.github.mr3zee.artlibrary.federation.peers.KnownPeers
import io.github.mr3zee.artlibrary.federation.remote.Caller
import io.github.mr3zee.artlibrary.federation.remote.ReceivedMessages
import io.github.mr3zee.artlibrary.federation.v1.EndFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.invoke
import java.sql.DriverManager
import kotlin.coroutines.CoroutineContext
import kotlin.coroutines.cancellation.CancellationException
import kotlin.io.path.createTempDirectory
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFails
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.uuid.Uuid
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Runnable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.io.bytestring.ByteString

/**
 * The gateway cancels a call after its time limit, and another instance cancels at any time. The database, the memory, and the files must
 * agree after it. Each test cancels before each step of the call, so also between the commit and the next line.
 */
class CanceledCallTest {
    private val endpoint = PublicEndpoint(domain("a.example"), 443)
    private val clock = TestClock()

    /** Runs a call and its transactions on this thread, one step after the other. */
    private class Steps {
        private val tasks = ArrayDeque<Runnable>()

        private inner class Queue : CoroutineDispatcher() {
            override fun dispatch(context: CoroutineContext, block: Runnable) {
                tasks += block
            }
        }

        private val caller = Queue()
        val database: CoroutineDispatcher = Queue()

        /** Returns `null` when the call was canceled. */
        @OptIn(ExperimentalCoroutinesApi::class)
        fun <T : Any> run(cancelBefore: Int? = null, call: suspend () -> T): T? {
            val result = CoroutineScope(SupervisorJob() + caller).async { call() }
            var step = 0
            while (true) {
                val task = tasks.removeFirstOrNull() ?: break
                if (step++ == cancelBefore) result.cancel()
                task.run()
            }
            assertTrue(result.isCompleted, "The call waits for something else than the database.")
            result.getCompletionExceptionOrNull()?.let { if (it is CancellationException) return null else throw it }
            return result.getCompleted()
        }
    }

    /** One service without its ports. */
    private inner class Service {
        val steps = Steps()
        val config = TestPostgres.createDatabase("federation")
        val database = ServiceDatabase.open("federation", config, steps.database)
        private val directory = createTempDirectory("federation-test")

        fun instance(): Instance = checkNotNull(steps.run { Instance.open(database, "a.example", FederationMode.OPEN) })

        fun keys(): OwnKeys = checkNotNull(
            steps.run {
                Instance.open(database, "a.example", FederationMode.OPEN)
                OwnKeys.open(database, endpoint.host, endpoint, file, clock.now())
            },
        )

        val file = KeyFile(directory.resolve("instance.key"))
        val repair = KeyRepair(database, file)

        fun execute(sql: String) = DriverManager.getConnection(config.jdbcUrl, config.user, config.password)
            .use { connection -> connection.createStatement().use { it.execute(sql) } }

        fun count(table: String): Int = DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
            connection.createStatement().executeQuery("SELECT count(*) FROM $table").use { it.next(); it.getInt(1) }
        }
    }

    /** Calls [test] with the number of each step, until the call ends before the cancellation. Returns the number of canceled calls. */
    private fun forEachStep(test: Service.(step: Int) -> Boolean): Int {
        for (step in 0..50) {
            val service = Service()
            val isDone = service.database.use { service.test(step) }
            if (isDone) return step
        }
        error("The call has too many steps.")
    }

    private fun Service.assertUsable(keys: OwnKeys, step: Int): Pair<String, String?> {
        val view = checkNotNull(steps.run { keys.view() })
        assertEquals(view.id, keys.current.publicKey.id, "step $step")
        val document = checkNotNull(InstanceDocument.parse(checkNotNull(steps.run { keys.publicDocument() }).encodeToByteArray(), endpoint.host))
        assertEquals(view.id, document.currentKey.id, "step $step")
        return view.id to view.nextId
    }

    @Test
    fun startOfARotation() {
        val canceled = forEachStep { step ->
            val keys = keys()
            val old = keys.current.publicKey.id
            val isDone = steps.run(step) { keys.startRotation(old) } != null
            val state = assertUsable(keys, step)
            assertEquals(old, state.first)
            // The administrator clicks again.
            checkNotNull(steps.run { keys.startRotation(old) })
            val (current, next) = assertUsable(keys, step)
            assertEquals(state.second ?: next, next, "step $step")
            assertEquals(old to true, current to (next != null))
            assertEquals(old to next, assertUsable(keys(), step), "after a restart, step $step")
            isDone
        }
        assertTrue(canceled >= 3, "$canceled")
    }

    @Test
    fun endOfARotation() {
        val canceled = forEachStep { step ->
            val keys = keys()
            checkNotNull(steps.run { keys.startRotation(keys.current.publicKey.id) })
            val next = checkNotNull(assertUsable(keys, step).second)
            val isDone = steps.run(step) { keys.confirmRotation(next) } != null
            // The next signature, before something loads the keys again.
            val signer = keys.current.publicKey.id
            val state = assertUsable(keys, step)
            assertEquals(state.first, signer, "step $step")
            assertEquals(state, assertUsable(keys(), step), "after a restart, step $step")
            checkNotNull(steps.run { keys.confirmRotation(next) })
            assertEquals(next to null, assertUsable(keys, step))
            assertEquals(next to null, assertUsable(keys(), step), "after a restart, step $step")
            isDone
        }
        assertTrue(canceled >= 3, "$canceled")
    }

    /**
     * The administrator stops the command, or the server loses its power. A failed write is the same case with an error. The old key
     * still works, or the new one does, or the same command works again.
     */
    @Test
    fun newIdentity() {
        for (isWaiting in listOf(false, true)) {
            val canceled = forEachStep { step ->
                val before = keys()
                val old = before.current.publicKey.id
                if (isWaiting) checkNotNull(steps.run { before.startRotation(old) })
                val isDone = steps.run(step) { repair.newIdentity(old) } != null
                val (current, next) = assertUsable(keys(), step)
                if (current == old) {
                    assertEquals(isWaiting, next != null, "step $step")
                    checkNotNull(steps.run { repair.newIdentity(old) })
                }
                val new = assertUsable(keys(), step)
                assertTrue(new.first != old && new.second == null, "step $step")
                assertEquals(1, count("instance_key"))
                isDone
            }
            assertTrue(canceled >= 3, "$canceled")
        }
    }

    @Test
    fun newIdentityAfterAFailure() = Service().run {
        database.use {
            val keys = keys()
            val old = keys.current.publicKey.id
            checkNotNull(steps.run { keys.startRotation(old) })
            execute(FAIL)
            execute("CREATE TRIGGER fail BEFORE INSERT ON instance_key FOR EACH ROW EXECUTE FUNCTION fail()")
            assertFails { steps.run { repair.newIdentity(old) } }
            execute("DROP TRIGGER fail ON instance_key")
            // The rows are complete, and the next key is in its copy. The same command works again.
            assertEquals(2, count("instance_key"))
            val next = assertFailsWith<InstanceKeyException> { keys() }.message.orEmpty()
            assertTrue("instance.key.next.replaced-1 has this key" in next, next)
            assertTrue(checkNotNull(steps.run { repair.newIdentity(old) }) is KeyRepair.Result.Done)
            assertTrue(assertUsable(keys(), 0).first != old)
        }
    }

    @Test
    fun cancelRotation() {
        val canceled = forEachStep { step ->
            val before = keys()
            val old = before.current.publicKey.id
            checkNotNull(steps.run { before.startRotation(old) })
            val next = checkNotNull(assertUsable(before, step).second)
            // The file of the next key is lost.
            file.promoteNext()
            file.writeNext(before.current)
            file.promoteNext()
            suspend fun cancel() = repair.cancelRotation(next) { DocumentLoad.Failed(DocumentLoad.Problem.CONNECTION) }
            val isDone = steps.run(step) { cancel() } != null
            if (count("instance_key") == 2) checkNotNull(steps.run { cancel() })
            assertEquals(old to null, assertUsable(keys(), step))
            isDone
        }
        assertTrue(canceled >= 2, "$canceled")
    }

    /** The key is in the first file, or only in the second one. */
    @Test
    fun acceptKey() {
        for (isNext in listOf(false, true)) {
            val canceled = forEachStep { step ->
                val old = keys().current.publicKey.id
                val key = InstanceKey.generate()
                file.writeNext(key)
                if (!isNext) file.promoteNext()
                val id = key.publicKey.id
                suspend fun accept() = repair.acceptKey(endpoint.host, id) { DocumentLoad.Failed(DocumentLoad.Problem.CONNECTION) }
                val isDone = steps.run(step) { accept() } != null
                checkNotNull(steps.run { accept() })
                assertEquals(id to null, assertUsable(keys(), step))
                assertTrue(old != id)
                isDone
            }
            assertTrue(canceled >= 3, "$canceled")
        }
    }

    /** The connection can break during the commit. Then the caller gets an error, and the database has the change. */
    @Test
    fun loadsTheKeysAgainAfterAFailure() = Service().run {
        database.use {
            val keys = keys()
            val old = keys.current.publicKey.id
            execute(FAIL)
            execute("CREATE TRIGGER fail BEFORE INSERT OR UPDATE ON instance_key FOR EACH ROW EXECUTE FUNCTION fail()")
            assertFails { steps.run { keys.startRotation(old) } }
            execute("ALTER TABLE instance_key DISABLE TRIGGER fail")
            assertEquals(old to null, assertUsable(keys, 0))
            checkNotNull(steps.run { keys.startRotation(old) })
            val next = checkNotNull(assertUsable(keys, 0).second)

            execute("ALTER TABLE instance_key ENABLE TRIGGER fail")
            assertFails { steps.run { keys.confirmRotation(next) } }
            execute("ALTER TABLE instance_key DISABLE TRIGGER fail")
            // The same as a commit with a lost answer.
            execute("UPDATE instance_key SET state = 'OLD' WHERE state = 'CURRENT'")
            execute("UPDATE instance_key SET state = 'CURRENT' WHERE state = 'NEXT'")
            assertEquals(next to null, assertUsable(keys, 0))
            assertEquals(next to null, assertUsable(keys(), 0))
        }
    }

    /** Otherwise the old key ends without a new one, and the service doesn't start again. */
    @Test
    fun endsNoKeyWithoutTheNextOne() = Service().run {
        database.use {
            val keys = keys()
            val old = keys.current.publicKey.id
            checkNotNull(steps.run { keys.startRotation(old) })
            val next = checkNotNull(assertUsable(keys, 0).second)
            execute("DELETE FROM instance_key WHERE state = 'NEXT'")
            assertFails { steps.run { keys.confirmRotation(next) } }
            assertEquals(old to null, assertUsable(keys, 0))
            assertEquals(old to null, assertUsable(keys(), 0))
        }
    }

    /** What the settings show and what the check of each call uses. */
    private fun Service.assertSameRules(instance: Instance, message: String) {
        // The copy decides before somebody opens the settings.
        val allowed = NAMES.filter(instance::allows)
        val shown = checkNotNull(steps.run { instance.state() })
        assertEquals(NAMES.filter(shown::allows), allowed, message)
        assertEquals(allowed, NAMES.filter(instance::allows), message)
        assertEquals(allowed, NAMES.filter(instance()::allows), "$message, after a restart")
    }

    @Test
    fun changeOfTheModeAndTheRules() {
        val changes = mapOf<String, suspend (Instance) -> InstanceState>(
            "mode" to { it.setMode(FederationMode.OFF) },
            "block" to { it.addRule(RuleList.BLOCK, "*.b.example") },
            "remove" to { it.removeRule(it.state().rules.single().id.toString()) },
        )
        for ((name, change) in changes) {
            val canceled = forEachStep { step ->
                val instance = instance()
                if (name == "remove") checkNotNull(steps.run { instance.addRule(RuleList.BLOCK, "c.example") })
                val isDone = steps.run(step) { change(instance) } != null
                assertSameRules(instance, "$name, step $step")
                isDone
            }
            assertTrue(canceled >= 3, "$name: $canceled")
        }
    }

    @Test
    fun loadsTheRulesAgainAfterAFailure() = Service().run {
        database.use {
            val instance = instance()
            execute(FAIL)
            execute("CREATE TRIGGER fail BEFORE UPDATE ON instance FOR EACH ROW EXECUTE FUNCTION fail()")
            assertFails { steps.run { instance.setMode(FederationMode.OFF) } }
            execute("DROP TRIGGER fail ON instance")
            // The same as a commit with a lost answer.
            execute("UPDATE instance SET mode = 'OFF'")
            checkNotNull(steps.run { instance.repair() })
            assertEquals(false, instance.allows("b.example"))

            // Each load of the settings changes the check too.
            execute("UPDATE instance SET mode = 'OPEN'")
            checkNotNull(steps.run { instance.state() })
            assertEquals(true, instance.allows("b.example"))
        }
    }

    private class OneAccount : AccountDirectory {
        val account = LocalAccount(Uuid.random(), "ann", "Ann")
        override suspend fun byId(id: Uuid) = account
        override suspend fun byUserName(userName: String) = account
        override suspend fun inactiveIds() = emptySet<Uuid>()
    }

    /** Without the signal, a stored message waits for the next run of the job. */
    @Test
    fun requestToAnotherInstance() {
        val accounts = OneAccount()
        val canceled = forEachStep { step ->
            val instance = instance()
            val peers = KnownPeers(database, instance, clock)
            var signals = 0
            val friends = Friends(database, accounts, instance, OtherInstances(peers, keys(), onNewMessage = { signals++ }), clock)
            val to = FriendAddress("kim", "b.example")
            val isDone = steps.run(step) { friends.sendRequest(accounts.account.id.toString(), to, invite = null) } != null
            assertEquals(count("outbox"), signals, "step $step")
            isDone
        }
        assertTrue(canceled >= 3, "$canceled")
    }

    @Test
    fun requestOfAnotherInstance() {
        val key = InstanceKey.generate()
        val caller = Caller(domain("b.example"), key.publicKey)
        val canceled = forEachStep { step ->
            val instance = instance()
            val peers = KnownPeers(database, instance, clock)
            peers.strangers.update(documentOf("b.example", key), clock.now())
            var signals = 0
            val messages = ReceivedMessages(database, OneAccount(), instance, peers, clock, equalTime = Duration.ZERO, onReceived = { signals++ }, onNewMessage = {})
            val request = RequestFriendshipRequest {
                friendshipId = ByteString(Uuid.random().toByteArray())
                senderUserName = "kim"
                senderDisplayName = "Kim"
                recipientUserName = "ann"
            }
            val isDone = steps.run(step) { messages.request(caller, request) } != null
            assertEquals(count("inbox"), signals, "step $step")
            isDone
        }
        assertTrue(canceled >= 3, "$canceled")
    }

    /** The other instance can cancel in the rest of the fixed time too. */
    @Test
    fun endOfAnotherInstance() {
        val key = InstanceKey.generate()
        val caller = Caller(domain("b.example"), key.publicKey)
        val canceled = forEachStep { step ->
            val instance = instance()
            val peers = KnownPeers(database, instance, clock)
            peers.strangers.update(documentOf("b.example", key), clock.now())
            var signals = 0
            val messages = ReceivedMessages(database, OneAccount(), instance, peers, clock, equalTime = Duration.ZERO, onReceived = { signals++ }, onNewMessage = {})
            val request = EndFriendshipRequest {
                friendshipId = ByteString(Uuid.random().toByteArray())
                senderUserName = "kim"
                recipientUserName = "ann"
            }
            val isDone = steps.run(step) { messages.end(caller, request) } != null
            assertEquals(count("inbox"), signals, "step $step")
            isDone
        }
        assertTrue(canceled >= 3, "$canceled")
    }

    private companion object {
        val NAMES = listOf("b.example", "a.b.example", "c.example")
        const val FAIL = "CREATE FUNCTION fail() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''broken''; END'"
    }
}
