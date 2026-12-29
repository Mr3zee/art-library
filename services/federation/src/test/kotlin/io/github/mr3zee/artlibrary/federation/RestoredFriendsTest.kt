package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsRequest
import io.github.mr3zee.artlibrary.friends.v1.InstanceErrorKind
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import java.nio.file.Path
import kotlin.io.path.createTempDirectory
import kotlin.io.path.readBytes
import kotlin.io.path.writeBytes
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.runBlocking

/** `b.example` gets a backup or a new identity, and `a.example` has friends there. */
class RestoredFriendsTest {
    private val clock = TestClock()
    private val network = TestNetwork()
    private val keyFileOfB: Path = createTempDirectory("restored-friends").resolve("instance.key")
    private val libraryOfB = FakeLibrary()
    private var databaseOfB = TestPostgres.createDatabase("federation")
    private var endpointOfB: PublicEndpoint? = null

    private fun startB() = TestFederation(
        "b.example", clock = clock, network = network, database = databaseOfB, keyFile = keyFileOfB, library = libraryOfB,
        configure = { it.copy(publicEndpoint = endpointOfB) },
    )

    private fun <T> b(test: suspend TestFederation.() -> T): T = startB().use { runBlocking { it.test() } }

    private class Backup(val database: DatabaseConfig, val key: ByteArray)

    private fun backUp() = Backup(TestPostgres.copyOf(databaseOfB), keyFileOfB.readBytes())

    private fun restore(backup: Backup) {
        databaseOfB = TestPostgres.copyOf(backup.database)
        keyFileOfB.writeBytes(backup.key)
    }

    private suspend fun settle() {
        network.settle()
        clock.advance(6.seconds)
        network.settle()
    }

    private suspend fun finishRecheck() {
        for (gap in listOf(1, 2, 3)) {
            clock.advance(gap.hours)
            settle()
        }
    }

    private fun command(vararg args: String): Int {
        val config = FederationConfig(GrpcServiceConfig(LOOPBACK, port = 0, databaseOfB), domain = "b.example", keyFile = keyFileOfB)
        return runKeyCommand(args.toList(), { config }, {}) { _, _ -> network.of("b.example") }
    }

    private suspend fun Person.friend(name: String) = view().friends.single { it.address.userName == name }

    private fun withA(test: suspend TestFederation.() -> Unit) =
        TestFederation("a.example", clock = clock, network = network).use { runBlocking { it.test() } }

    private suspend fun befriend(first: Person, second: Person, domain: String) {
        first.send("${second.name}@$domain")
        settle()
        second.acceptFrom(first.name)
        settle()
    }

    /** P-053: each user decides for each friend. */
    @Test
    fun friendsDecideAboutANewIdentity() = withA {
        val (ann, bob) = listOf(person("ann"), person("bob"))
        libraryOfB.add("kim").setBooks { listOf(FakeBook()) }
        ann.owner.setBooks { listOf(FakeBook(), FakeBook()) }
        val kimOwner = libraryOfB.owner("kim")
        val old = b {
            val kim = Person(this, kimOwner)
            befriend(ann, kim, "b.example")
            befriend(bob, kim, "b.example")
            // A waiting rotation makes a third key.
            network.documents["b.example"] = loaded(documentOf("b.example", contact.keys.current, version = 1))
            startRotation()
            key
        }
        network.documents.clear()
        assertEquals(0, command("new-identity", "b.example", "--confirm", old.id))
        b {
            assertNotEquals(old, key)
            assertEquals(1, select("SELECT state FROM instance_key") { it.getString(1) }.size)
            val kim = Person(this, kimOwner)
            // The first run of the jobs calls each friend. So the recheck starts at once and not with the next load after 24 hours.
            settle()
            assertEquals(FriendCondition.OPEN, ann.friend("kim").condition)
            assertEquals(RoomClosedReason.OFFLINE, kim.visit(kim.friendId("ann")).closed())
            finishRecheck()
            for (person in listOf(ann, bob)) {
                val friend = person.friend("kim")
                assertEquals(FriendCondition.NEW_LOCK, friend.condition)
                assertEquals(old.id to key.id, friend.newLock.knownKeyId to friend.newLock.offeredKeyId)
            }
            assertEquals(RoomClosedReason.PAUSED, kim.visit(kim.friendId("ann")).closed())

            ann.confirmLock(ann.friendId("kim"), key.id)
            settle()
            assertEquals(1, ann.visit(ann.friendId("kim")).items().size)
            assertEquals(2, kim.visit(kim.friendId("ann")).items().size)
            // The decision of one user changes nothing for the other one.
            assertEquals(FriendCondition.NEW_LOCK, bob.friend("kim").condition)
            assertEquals(RoomClosedReason.PAUSED, kim.visit(kim.friendId("bob")).closed())
            bob.removeFriend("kim")
            settle()
            assertEquals(FriendCondition.OPEN, ann.friend("kim").condition)
        }
    }

    /** D-059: the friend knows a higher number for another endpoint, and the backup has the endpoint of the configuration. */
    @Test
    fun friendsFollowTheEndpointOfAnOldBackup() = withA {
        val ann = person("ann")
        val kimOwner = libraryOfB.add("kim").also { kim -> kim.setBooks { listOf(FakeBook()) } }
        endpointOfB = PublicEndpoint(domain("first.b.example"), 443)
        b { befriend(ann, Person(this, kimOwner), "b.example") }
        val backup = backUp()
        clock.advance(2.days)
        endpointOfB = PublicEndpoint(domain("second.b.example"), 443)
        suspend fun endpointOfVisit(): List<String> {
            assertEquals(1, ann.visit(ann.friendId("kim")).items().size)
            return network.calls.last { it.request is ReadSharedLibraryRequest }.endpoints
        }
        b {
            settle()
            assertEquals(listOf("second.b.example:443"), endpointOfVisit())
        }

        clock.advance(2.days)
        restore(backup)
        endpointOfB = PublicEndpoint(domain("first.b.example"), 443)
        b {
            settle()
            assertEquals(listOf("first.b.example:443"), endpointOfVisit())
            val instance = settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings
            assertEquals(1, instance.knownInstances.size)
            assertFalse(this@withA.settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings.knownInstances.single().presence.hasLastError)
        }
    }

    /** The guide says it: the friendship comes back on this side only. */
    @Test
    fun aBackupBringsAnEndedFriendshipBackOnOneSide() = withA {
        val ann = person("ann")
        val kimOwner = libraryOfB.add("kim").also { kim -> kim.setBooks { listOf(FakeBook()) } }
        b { befriend(ann, Person(this, kimOwner), "b.example") }
        val backup = backUp()
        b {
            Person(this, kimOwner).removeFriend("ann")
            settle()
            assertEquals(emptyList(), ann.view().friends)
        }
        restore(backup)
        b {
            settle()
            val kim = Person(this, kimOwner)
            assertEquals(FriendCondition.OPEN, kim.friend("ann").condition)
            assertEquals(RoomClosedReason.NOT_FRIENDS, kim.visit(kim.friendId("ann")).closed())
            assertEquals(FriendCondition.NOT_AVAILABLE, kim.friend("ann").condition)
            // The repair of the guide.
            kim.removeFriend("ann")
            settle()
            assertEquals(emptyList(), kim.view().friends)
        }
    }

    /**
     * All parts are from before a rotation, so the service starts. The friends ignore the replaced key for good, and only a new identity
     * helps.
     */
    @Test
    fun friendsNeverGoBackToAReplacedKey() = withA {
        val ann = person("ann")
        val kimOwner = libraryOfB.add("kim").also { kim -> kim.setBooks { listOf(FakeBook()) } }
        b { befriend(ann, Person(this, kimOwner), "b.example") }
        val backup = backUp()
        val new = b {
            startRotation()
            settle()
            assertEquals(1, ann.visit(ann.friendId("kim")).items().size)
            key
        }
        restore(backup)
        val old = b {
            assertNotEquals(new, key)
            repeat(3) {
                clock.advance(1.days)
                settle()
            }
            assertEquals(FriendCondition.OPEN, ann.friend("kim").condition)
            assertEquals(RoomClosedReason.OFFLINE, ann.visit(ann.friendId("kim")).closed())
            // The administrator of the restored instance can see it.
            val known = settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings.knownInstances.single()
            assertTrue(known.presence.hasLastError)
            assertEquals(InstanceErrorKind.NO_VALID_SIGNATURE, known.lastError.kind)
            val since = settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings.ownKeyRejectedSince
            assertTrue(since.isNotEmpty() && since < known.lastError.day, "The first day stays while the error comes again: $since")
            key
        }
        assertEquals(0, command("new-identity", "b.example", "--confirm", old.id))
        b {
            settle()
            finishRecheck()
            assertEquals(FriendCondition.NEW_LOCK, ann.friend("kim").condition)
            ann.confirmLock(ann.friendId("kim"), key.id)
            settle()
            assertEquals(1, ann.visit(ann.friendId("kim")).items().size)
            repeat(3) {
                clock.advance(1.days)
                settle()
            }
            assertFalse(settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings.presence.hasOwnKeyRejectedSince)
        }
    }

    /** The guide says it: a clock far in the future gives a number that a later restore can't pass. A new key counts from the start. */
    @Test
    fun aRotationRepairsTheNumberOfAWrongClock() = withA {
        val ann = person("ann")
        val kimOwner = libraryOfB.add("kim").also { kim -> kim.setBooks { listOf(FakeBook()) } }
        endpointOfB = PublicEndpoint(domain("first.b.example"), 443)
        b { befriend(ann, Person(this, kimOwner), "b.example") }
        val backup = backUp()
        b {
            // One start with a clock in the year 2099.
            execute("UPDATE instance SET endpoints_version = 4070908800")
        }
        clock.advance(2.days)
        b {
            clock.advance(1.days)
            settle()
        }
        restore(backup)
        endpointOfB = PublicEndpoint(domain("second.b.example"), 443)
        suspend fun endpointOfVisit(): List<String> {
            ann.visit(ann.friendId("kim"))
            return network.calls.last { it.request is ReadSharedLibraryRequest }.endpoints
        }
        b {
            repeat(3) {
                clock.advance(1.days)
                settle()
            }
            assertEquals(listOf("first.b.example:443"), endpointOfVisit())
            startRotation()
            clock.advance(1.days)
            settle()
            assertEquals(listOf("second.b.example:443"), endpointOfVisit())
        }
    }

    /** The friends know the key of the file, also without the proof in the restored database. */
    @Test
    fun friendsContinueAfterAcceptKey() = withA {
        val ann = person("ann")
        val kimOwner = libraryOfB.add("kim").also { kim -> kim.setBooks { listOf(FakeBook()) } }
        b { befriend(ann, Person(this, kimOwner), "b.example") }
        val old = backUp()
        val new = b {
            startRotation()
            settle()
            key
        }
        restore(Backup(old.database, keyFileOfB.readBytes()))
        network.instances.remove("b.example")
        assertEquals(0, command("accept-key", "b.example", "--confirm", new.id))
        b {
            clock.advance(1.days)
            settle()
            assertEquals(new, key)
            assertEquals(FriendCondition.OPEN, ann.friend("kim").condition)
            val kim = Person(this, kimOwner)
            assertEquals(1, ann.visit(ann.friendId("kim")).items().size)
            assertEquals(0, kim.visit(kim.friendId("ann")).items().size)
        }
    }
}
