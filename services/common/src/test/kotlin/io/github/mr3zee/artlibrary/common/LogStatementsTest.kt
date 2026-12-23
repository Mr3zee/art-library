package io.github.mr3zee.artlibrary.common

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The arguments that a log statement of the level `INFO` or higher can have. None of them has data of a user. A new one needs a
 * check of all its possible values.
 */
private val allowedArguments = setOf(
    // Exceptions. The appender removes their messages.
    "e", "failure", "e.logText()", "failure.logText()",
    // Names of services, sources, calls, and threads.
    "name", "source.name", "method.getFullMethodName()", "unavailable.joinToString()", "thread.name",
    // The configuration.
    "config.host", "config.safeUrl", "server.port", "it.port",
    // Federation: enum values, the public key ID of this instance, and the kind of a message.
    "failure.code", "failure.reason", "failure.isSigned", "key.publicKey.id", "message.kind", "failures", "cause", "interval",
    "method.fullMethodName", "methodDescriptor.fullMethodName",
    // Times, numbers, and HTTP.
    "pause", "maxSide", "BOOKS_API_CHECK", "DATABASE_PAUSE", "editionIds.size - editions.size", "call.loggedRequest()", "loggedRequest()", "e.status",
)

/** `e.message` where the type of the exception has only fixed texts and the configuration. */
private val allowedInFile = setOf(
    "Service.kt" to "e.message", "CoverService.kt" to "e.message", "AllInOne.kt" to "e.message",
    // The own domain, the address of the port, and the path of the key file are in the configuration.
    "Federation.kt" to "domain", "Federation.kt" to "config.externalHost", "OwnKeys.kt" to "domain", "OwnKeys.kt" to "file.path",
    // The ID of a public key in the own key file, and the new name of this file.
    "OwnKeys.kt" to "unknown.id", "OwnKeys.kt" to "unknownId", "OwnKeys.kt" to "copy",
    // The mode that the administrator selected: `OFF`, `OPEN`, or `ALLOWLIST`.
    "Instance.kt" to "mode",
    // The only line with another domain: a request in its name has no valid signature.
    "FederationGuard.kt" to "domain",
    // The fixed text of `SharedSourceWarning`.
    "FederationGuard.kt" to "it",
)

/** A pattern can't find a name or a title in a message, so this test checks the statements in the code. */
class LogStatementsTest {
    private class Statement(val file: File, val line: Int, val arguments: List<String>)

    @Test
    fun argumentsHaveNoPersonalData() {
        val sources = File(checkNotNull(System.getProperty("services.sources")))
        val files = sources.walk().filter { it.extension == "kt" && "/src/main/" in it.path }.toList()
        val statements = files.flatMap(::statements)
        assertTrue(statements.size >= 30, "Only ${statements.size} statements")
        assertEquals("", problems(statements).joinToString("\n"))
    }

    @Test
    fun findsProblems() {
        val file = File.createTempFile("Statements", ".kt")
        try {
            file.writeText(
                """
                log.info("Fixed {}", name)
                log.warn("User ${'$'}userName")
                log.error("Title {}, {}", title(1, 2), e)
                log.error(message)
                log.debug("Hidden {}", title)
                log.warn(
                    "Two " +
                        "parts, {}", userName,
                )
                log.atWarn().setMessage(userName).log()
                """.trimIndent(),
            )
            assertEquals(listOf(2, 3, 4, 6, 10), problems(statements(file)).map { it.substringAfter(':').substringBefore(':').toInt() })
        } finally {
            file.delete()
        }
    }

    private fun problems(statements: List<Statement>) = statements.flatMap { statement ->
        statement.arguments.mapIndexedNotNull { index, argument ->
            val isFine = (statement.file.name to argument) in allowedInFile ||
                if (index == 0) isFixedText(argument) else argument in allowedArguments
            "${statement.file.name}:${statement.line}: $argument".takeUnless { isFine }
        }.take(1)
    }

    private fun isFixedText(argument: String) = '$' !in argument && Regex("(\"([^\"\\\\]|\\\\.)*\"\\s*\\+?\\s*)+").matches(argument)

    private fun statements(file: File): List<Statement> {
        val text = file.readText()
        return Regex("(?:\\.|log\\.write \\{ )(info|warn|error|setMessage|addArgument|addKeyValue)\\(").findAll(text).map { match ->
            Statement(file, text.take(match.range.first).count { it == '\n' } + 1, arguments(text, match.range.last + 1))
        }
            // `error()` without an argument is another function.
            .filter { it.arguments != listOf("") }.toList()
    }

    /** Splits the text after an opening parenthesis at the commas of the first level, until the closing one. */
    private fun arguments(text: String, start: Int): List<String> {
        val parts = mutableListOf(StringBuilder())
        var depth = 0
        var isText = false
        var index = start
        while (isText || depth > 0 || text[index] != ')') {
            val char = text[index]
            when {
                isText && char == '\\' -> parts.last().append(text[index++])
                char == '"' -> isText = !isText
                !isText && char in "([{" -> depth++
                !isText && char in ")]}" -> depth--
            }
            if (!isText && depth == 0 && char == ',') parts += StringBuilder() else parts.last().append(text[index])
            index++
        }
        return parts.map { it.toString().trim() }.filterIndexed { i, part -> i == 0 || part.isNotEmpty() }
    }
}
