package io.github.mr3zee.artlibrary.common

import com.zaxxer.hikari.pool.HikariPool.PoolInitializationException
import io.grpc.StatusException
import io.grpc.StatusRuntimeException
import kotlinx.coroutines.TimeoutCancellationException
import org.postgresql.util.PSQLException
import java.sql.SQLException
import java.sql.SQLTransientConnectionException

/**
 * An exception whose message never has data of a user: no name, ID, title, ISBN, search text, or complete address. The log
 * shows only the class of all other exceptions.
 */
interface SafeMessage

private const val MAX_CAUSES = 5
private const val MAX_FRAMES = 30
private const val MAX_SUPPRESSED = 3

/** The SQL states of a server without a connection, a sign-in, a database, or resources. No row is in their messages. */
private val SAFE_SQL_STATES = listOf("08", "28", "3D", "53", "57P")

/** The exception and its causes in one line, without the messages that can have data of a user. */
fun Throwable.logText(): String = causes().joinToString(", caused by ") { it.safeText() }

/** The stack trace with the texts of [logText] and a limit for its length. */
internal fun Throwable.safeStackTrace(): String = buildString {
    causes().forEachIndexed { index, e ->
        if (index > 0) append("Caused by: ")
        appendLine(e.safeText())
        e.stackTrace.take(MAX_FRAMES).forEach { appendLine("\tat $it") }
        if (e.stackTrace.size > MAX_FRAMES) appendLine("\t... ${e.stackTrace.size - MAX_FRAMES} more")
        e.suppressed.take(MAX_SUPPRESSED).forEach { appendLine("\tSuppressed: ${it.safeText()}") }
    }
}.trimEnd()

private fun Throwable.causes(): List<Throwable> = generateSequence(this) { it.cause }.take(MAX_CAUSES).toList()

private fun Throwable.safeText(): String {
    val detail = when (this) {
        is SafeMessage, is TimeoutCancellationException, is OutOfMemoryError, is PoolInitializationException -> message
        is StatusRuntimeException -> status.code.name
        is StatusException -> status.code.name
        is SQLException -> sqlText()
        else -> null
    }
    return listOfNotNull(javaClass.name, detail).joinToString(": ")
}

private fun SQLException.sqlText(): String {
    val constraint = (this as? PSQLException)?.serverErrorMessage?.constraint
    val isSafe = this is SQLTransientConnectionException || SAFE_SQL_STATES.any { sqlState.orEmpty().startsWith(it) }
    return listOfNotNull("SQL state $sqlState", constraint?.let { "constraint $it" }, message.takeIf { isSafe }).joinToString(", ")
}
