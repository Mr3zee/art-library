package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.federation.instance.KeyFile
import io.github.mr3zee.artlibrary.federation.instance.KeyRepair
import io.github.mr3zee.artlibrary.federation.remote.InstanceNetwork
import io.github.mr3zee.artlibrary.federation.remote.PublicNetwork
import io.opentelemetry.api.OpenTelemetry
import java.nio.file.Path
import java.sql.DriverManager
import java.sql.SQLException
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.jetbrains.exposed.v1.jdbc.exists
import org.jetbrains.exposed.v1.jdbc.selectAll

private const val DONE = 0
private const val FAILED = 1
private const val NOT_CONFIRMED = 2

private const val USAGE = """Commands for the instance key. Without a command, the service starts.

  backup-keys <directory>
      Writes the key files to an empty directory. The service can run.
  new-identity <domain> [--confirm <ID of the current key>]
      Makes a new key when the old one is lost. Each friend on another instance must confirm it.
  accept-key <domain> [--confirm <ID of the key in the file>]
      Stores the key of the key file in a database that is older than the file.
  cancel-rotation <domain> [--confirm <ID of the next key>]
      Keeps the current key when the next key of a waiting rotation is lost.

Stop the service before each command except backup-keys. docs/backup.md has the complete steps."""

/**
 * Runs a command for the instance key. It returns the exit code of the process: 0 after a success, 1 after a failure, and 2 when it changed
 * nothing because the confirmation or an argument is missing. After 0, the service starts.
 *
 * @param args the arguments of the process
 * @param config reads the configuration of the service
 * @param print gets each line for the administrator. No line has a private key.
 */
fun runKeyCommand(
    args: List<String>,
    config: () -> FederationConfig = { FederationConfig.fromEnvironment() },
    print: (String) -> Unit = ::println,
): Int = runKeyCommand(args, config, print) { settings, domain -> PublicNetwork(settings, setOf(domain), OpenTelemetry.noop()) }

/** @param network a test replaces it */
internal fun runKeyCommand(
    args: List<String>, config: () -> FederationConfig, print: (String) -> Unit, network: (FederationConfig, FederationDomain) -> InstanceNetwork,
): Int {
    val command = parseCommand(args)
    if (command == null) {
        print(USAGE)
        return NOT_CONFIRMED
    }
    return try {
        runBlocking { KeyCommands(config(), print, network).run(command) }
    } catch (e: StartupException) {
        print("The command failed: ${e.message}")
        FAILED
    }
}

private sealed interface KeyCommand {
    class Backup(val directory: Path) : KeyCommand
    class NewIdentity(val domain: String, val confirmedKeyId: String?) : KeyCommand
    class AcceptKey(val domain: String, val confirmedKeyId: String?) : KeyCommand
    class CancelRotation(val domain: String, val confirmedKeyId: String?) : KeyCommand
}

private fun parseCommand(args: List<String>): KeyCommand? {
    val name = args.firstOrNull()
    val target = args.getOrNull(1)?.takeIf { it.isNotBlank() && !it.startsWith("-") } ?: return null
    val confirmed = when {
        args.size == 2 -> null
        args.size == 4 && args[2] == "--confirm" && name != "backup-keys" -> args[3]
        else -> return null
    }
    return when (name) {
        "backup-keys" -> KeyCommand.Backup(Path.of(target))
        "new-identity" -> KeyCommand.NewIdentity(target, confirmed)
        "accept-key" -> KeyCommand.AcceptKey(target, confirmed)
        "cancel-rotation" -> KeyCommand.CancelRotation(target, confirmed)
        else -> null
    }
}

private class KeyCommands(
    private val config: FederationConfig,
    private val print: (String) -> Unit,
    private val network: (FederationConfig, FederationDomain) -> InstanceNetwork,
) {
    suspend fun run(command: KeyCommand): Int = when (command) {
        is KeyCommand.Backup -> backUp(command.directory).let { (key, files) ->
            print("The key ${key.id} is saved in ${files.joinToString(" and ")}. Everybody with these files can act as this instance.")
            print("Save the databases and the covers too. Then confirm the backup in the settings of the administrator.")
            DONE
        }
        is KeyCommand.NewIdentity -> {
            val domain = checkDomain(command.domain)
            show(domain, repair(domain) { newIdentity(command.confirmedKeyId) }, "new-identity", command.confirmedKeyId) {
                "This gives $domain a new identity. The key $it ends for good, also when you find its file later. All friendships with other instances pause until each friend " +
                    "confirms the new key. The friends see the question after about 6 hours. Friends on this instance notice nothing."
            }
        }
        is KeyCommand.AcceptKey -> {
            val domain = checkDomain(command.domain)
            val result = repair(domain) { acceptKey(domain, command.confirmedKeyId) { network(config, domain).loadOwnDocument(domain) } }
            show(domain, result, "accept-key", command.confirmedKeyId) {
                "Nothing proves that the key $it of the file belongs to $domain. Accept it only when you know that this instance used it before. " +
                    "Friends on other instances who know this key notice nothing. For all others, the friendship pauses, and each of them decides " +
                    "if they trust the key. The key of the database ends for good."
            }
        }
        is KeyCommand.CancelRotation -> {
            val domain = checkDomain(command.domain)
            val result = repair(domain) { cancelRotation(command.confirmedKeyId) { network(config, domain).loadOwnDocument(domain) } }
            show(domain, result, "cancel-rotation", command.confirmedKeyId) {
                "This ends the rotation to the key $it, and $domain keeps its current key. Did a static web server ever have the document with " +
                    "the key $it? Then other instances can know this key and reject the current one for good, and only \"new-identity\" helps."
            }
        }
    }

    private fun show(domain: FederationDomain, result: KeyRepair.Result, command: String, confirmed: String?, warning: (String) -> String): Int =
        when (result) {
            KeyRepair.Result.NotNeeded -> {
                print("The database already has the key of the file. Nothing changed. Start the service.")
                DONE
            }
            is KeyRepair.Result.Refused -> {
                print("${result.question.reason} ${warning(result.question.keyId)}")
                if (confirmed != null) print("The confirmation has another key: $confirmed.")
                print("Nothing changed. To continue, run: $command $domain --confirm ${result.question.keyId}")
                NOT_CONFIRMED
            }
            is KeyRepair.Result.Done -> {
                print("The instance $domain now has the key ${result.changed.key.id}. Start the service, and make a new backup.")
                if (result.changed.copies.isNotEmpty()) {
                    print("The earlier key files are now ${result.changed.copies.joinToString(" and ")}. Delete them when you don't need them.")
                }
                print("When a static web server has your document, publish the new one from the settings of the administrator.")
                DONE
            }
        }

    /** The name in the command protects against a command for another instance. */
    private fun checkDomain(text: String): FederationDomain {
        val own = config.domain ?: throw StartupException("This instance has no domain. Set FEDERATION_DOMAIN first.")
        if (text != own) throw StartupException("The domain of this instance is $own, and the command has \"$text\".")
        return domainOf(own)
    }

    /** The service can run, also in an older version, so this command never changes the database. */
    private suspend fun backUp(directory: Path) = ServiceDatabase.openWithoutMigration("federation", config.grpc.database).use { database ->
        if (!database.query { InstanceKeyTable.exists() }) throw StartupException("The database has no table for an instance key, so there is nothing to save.")
        KeyRepair(database, KeyFile(config.keyFile)).backUp(directory)
    }

    private suspend fun <T> repair(domain: FederationDomain, action: suspend KeyRepair.() -> T): T {
        // The service has the keys in memory, and it doesn't see a change of the database.
        requireStoppedService(config.grpc.database)
        return ServiceDatabase.open("federation", config.grpc.database).use { database ->
            val stored = database.query { InstanceTable.selectAll().singleOrNull()?.get(InstanceTable.domain) }
            if (stored != null && stored != domain.toString()) {
                throw StartupException("The database belongs to the domain $stored, and FEDERATION_DOMAIN is $domain.")
            }
            KeyRepair(database, KeyFile(config.keyFile)).action()
        }
    }
}

private val STOP_WAIT = 5.seconds

/**
 * The connections of the service show that it runs, because its pool always has some. A stopped service can need a moment until Postgres
 * closes them.
 */
private suspend fun requireStoppedService(database: DatabaseConfig) {
    val end = TimeSource.Monotonic.markNow() + STOP_WAIT
    while (hasOtherConnections(database)) {
        if (end.hasPassedNow()) {
            throw StartupException("The service still runs, or another program uses the database of `federation`. Stop it first.")
        }
        delay(200.milliseconds)
    }
}

private fun hasOtherConnections(database: DatabaseConfig): Boolean = try {
    DriverManager.getConnection(database.jdbcUrl, database.user, database.password).use { connection ->
        val sql = "SELECT count(*) > 0 FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid()"
        connection.createStatement().executeQuery(sql).use { it.next() && it.getBoolean(1) }
    }
} catch (e: SQLException) {
    throw StartupException("Can't connect to the database ${database.safeUrl} (SQL state ${e.sqlState}). Check FEDERATION_DB_URL and FEDERATION_DB_PASSWORD.", e)
}
