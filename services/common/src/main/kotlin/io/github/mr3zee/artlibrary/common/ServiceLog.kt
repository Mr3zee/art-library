package io.github.mr3zee.artlibrary.common

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.classic.spi.ThrowableProxy
import ch.qos.logback.core.UnsynchronizedAppenderBase
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.common.AttributeKey.stringKey
import io.opentelemetry.api.logs.Severity
import io.opentelemetry.api.trace.Span
import io.opentelemetry.api.trace.SpanContext
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.slf4j.LoggerFactory
import org.slf4j.bridge.SLF4JBridgeHandler
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit.MILLIS
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit.SECONDS
import kotlin.time.Duration.Companion.minutes
import kotlin.time.TimeMark
import kotlin.time.TimeSource

private const val OWN_LOGGERS = "io.github.mr3zee.artlibrary"

/** The libraries whose messages have only the configuration and the state of the process. */
private val SAFE_LIBRARIES = listOf("org.flywaydb.", "com.zaxxer.hikari.", "io.opentelemetry.")

private const val HIDDEN = "A library reports a problem. Its message can have personal data, so only LOG_LEVEL=DEBUG shows it."

/** The number of different entries of one library with a hidden message. */
private const val HIDDEN_KEYS = 64

private const val MAX_MESSAGE_CHARS = 2_000
private const val MAX_STACK_CHARS = 16_000

internal enum class LogFormat { TEXT, JSON }

/**
 * @property service the name of the service in each line
 * @property isComplete the console shows each message without a change. The export never does.
 */
internal class LogSettings(val service: String, val format: LogFormat, val isComplete: Boolean, val telemetry: OpenTelemetry)

/**
 * Reads `LOG_FORMAT` and `LOG_LEVEL`, and sends the log to [telemetry] too. The logs of `java.util.logging` and exceptions
 * that no code catches take the same way.
 *
 * @throws StartupException when a value isn't valid
 */
internal fun configureLog(service: String, environment: Environment, telemetry: OpenTelemetry) {
    val formatName = environment.string("LOG_FORMAT", "text")
    val format = LogFormat.entries.find { it.name.equals(formatName, ignoreCase = true) }
        ?: throw StartupException("LOG_FORMAT must be text or json, but it is \"$formatName\".")
    val levelName = environment.string("LOG_LEVEL", "INFO")
    val level = listOf(Level.DEBUG, Level.INFO, Level.WARN, Level.ERROR).find { it.levelStr.equals(levelName, ignoreCase = true) }
        ?: throw StartupException("LOG_LEVEL must be DEBUG, INFO, WARN, or ERROR, but it is \"$levelName\".")
    (LoggerFactory.getLogger(OWN_LOGGERS) as Logger).level = level
    ServiceLog.settings = LogSettings(service, format, isComplete = level == Level.DEBUG, telemetry)

    SLF4JBridgeHandler.removeHandlersForRootLogger()
    SLF4JBridgeHandler.install()
    val log = LoggerFactory.getLogger("$OWN_LOGGERS.Uncaught")
    Thread.setDefaultUncaughtExceptionHandler { thread, e -> log.error("The thread {} ended with an exception", thread.name, e) }
}

/**
 * Writes each log event to the console and to the export. Before that, it removes the values that can identify a user, limits
 * the length, and limits the repetitions.
 */
class ServiceLog : UnsynchronizedAppenderBase<ILoggingEvent>() {
    private var timer: ScheduledExecutorService? = null

    override fun start() {
        // Without the timer, the summary of the last repetitions would wait for the next equal entry.
        timer = Executors.newSingleThreadScheduledExecutor { task -> Thread(task, "log-summary").apply { isDaemon = true } }
            .apply { scheduleWithFixedDelay({ writeSummaries(all = false) }, 5, 5, SECONDS) }
        super.start()
    }

    override fun stop() {
        timer?.shutdownNow()
        super.stop()
    }

    override fun append(event: ILoggingEvent) {
        val error = (event.throwableProxy as? ThrowableProxy)?.throwable
        val message = safeMessage(event)
        val line = LogLine(
            event.instant, event.level, event.loggerName, message.oneLine(), error?.javaClass?.name,
            error?.safeStackTrace()?.take(MAX_STACK_CHARS), Span.current().spanContext,
        )
        if (event.level.isGreaterOrEqual(Level.WARN)) {
            val isAllowed = limit.tryAcquire(repetitionKey(event, message, error), line)
            writeSummaries(all = false)
            if (!isAllowed) return
        }
        val complete = if (!settings.isComplete) line
        else line.copy(message = event.formattedMessage, stackTrace = error?.stackTraceToString()?.trimEnd())
        write(line, complete)
    }

    internal companion object {
        @Volatile
        var settings = LogSettings("art-library", LogFormat.TEXT, isComplete = false, OpenTelemetry.noop())

        private val limit = RepetitionLimit<LogLine>()

        /** The limit is one object for the process. A test forgets the entries of the tests before it. */
        fun forgetRepetitions() = limit.clear()

        /** @param all also the summaries of entries whose minute isn't over, for the end of the process */
        fun writeSummaries(all: Boolean) {
            for ((line, count) in limit.takeSkipped(all)) {
                val summary = line.copy(
                    time = Instant.now(), message = "$count more entries like this were suppressed: ${line.message}",
                    stackTrace = null, span = SpanContext.getInvalid(),
                )
                write(summary, summary)
            }
        }

        private fun write(exported: LogLine, shown: LogLine) {
            val settings = settings
            if (exported.level.isGreaterOrEqual(Level.INFO)) exported.export(settings.telemetry)
            val text = when (settings.format) {
                LogFormat.TEXT -> shown.toText(settings.service)
                LogFormat.JSON -> shown.toJson(settings.service)
            }
            // One call for the complete entry, so that the entries of two threads don't mix.
            System.out.write("$text\n".toByteArray())
            System.out.flush()
        }
    }
}

/** The times and counts in a message of the connection pool. They must not make each entry a new one. */
private val changingNumbers = Regex("\\d+ms|=\\d+")

/** Two entries with the same key are repetitions. Another cause, SQL state, or place in the code is another entry. */
private fun repetitionKey(event: ILoggingEvent, message: String, error: Throwable?): String {
    // Some libraries put a path into the template, so the number of different keys needs a limit.
    val hidden = if (message == HIDDEN) Math.floorMod(event.message.hashCode(), HIDDEN_KEYS) else ""
    val text = listOf(event.level, event.loggerName, hidden, error?.stackTrace?.firstOrNull(), error?.logText(), message)
    return text.joinToString(" ").take(MAX_MESSAGE_CHARS).replace(changingNumbers, "")
}

private fun safeMessage(event: ILoggingEvent): String {
    val name = event.loggerName
    val isSafe = name.startsWith("$OWN_LOGGERS.") || SAFE_LIBRARIES.any(name::startsWith)
    return if (isSafe) {
        // The patterns are slow for a very long text. The rest is long enough that a cut secret isn't in the final message.
        event.formattedMessage.orEmpty().take(2 * MAX_MESSAGE_CHARS).withoutIds()
    } else HIDDEN
}

/**
 * The own messages have no personal data, and `LogStatementsTest` checks their arguments. This finds a mistake in them. The key ID
 * of an instance has 26 lowercase characters and stays, because an administrator needs it.
 */
private val secrets = Regex(
    "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" + // an ID
        "|(?<![0-9a-zA-Z])([0-9a-fA-F]{64}|[0-9a-fA-F]{32})(?![0-9a-zA-Z])" + // the key of a cover, or another hash
        // Base64url of 16, 24, 32, or 64 bytes with a small letter, a capital letter, and a digit: a token, or a version.
        "|(?<![\\w-])(?=[\\w-]*[a-z])(?=[\\w-]*[A-Z])(?=[\\w-]*[0-9])([\\w-]{86}|[\\w-]{43}|[\\w-]{32}|[\\w-]{22})(?![\\w-])" +
        "|[\\w.+-]{1,64}@[\\w-]+(\\.[\\w-]+)+", // an e-mail address, or the address of a friend
)

private val isbns = Regex("(?<![\\w-])(97[89][ -]?)?[0-9]([ -]?[0-9]){8}[ -]?[0-9Xx](?![\\w-])")

private fun String.withoutIds(): String =
    replace(secrets, "...").replace(isbns) { if (isIsbn(it.value.filter(Char::isLetterOrDigit))) "..." else it.value }

/** Checks the last digit, because a time and a size are numbers too. */
private fun isIsbn(text: String): Boolean {
    val digits = text.map { if (it in "Xx") 10 else it.digitToInt() }
    return if (digits.size == 13) digits.withIndex().sumOf { (i, digit) -> digit * (if (i % 2 == 0) 1 else 3) } % 10 == 0
    else digits.withIndex().sumOf { (i, digit) -> digit * (10 - i) } % 11 == 0
}

/** A value with a line break can't start a new entry. */
private fun String.oneLine(): String {
    val text = if (length > MAX_MESSAGE_CHARS) take(MAX_MESSAGE_CHARS) + "..." else this
    return text.map { if (it.isISOControl()) ' ' else it }.joinToString("")
}

/** One entry of the log with all its fields. */
private data class LogLine(
    val time: Instant,
    val level: Level,
    val logger: String,
    val message: String,
    val errorClass: String?,
    val stackTrace: String?,
    val span: SpanContext,
) {
    fun toText(service: String): String = buildString {
        append(textTime.format(time)).append(' ').append(level.levelStr.padEnd(5)).append(" [").append(service).append("] ")
        append(logger.substringAfterLast('.'))
        if (span.isValid) append(" [trace_id=").append(span.traceId).append(" span_id=").append(span.spanId).append(']')
        append(" - ").append(message)
        stackTrace?.let { append('\n').append(it) }
    }

    fun toJson(service: String): String = buildJsonObject {
        put("time", time.truncatedTo(MILLIS).toString())
        put("level", level.levelStr)
        put("service", service)
        put("logger", logger)
        put("message", message)
        if (span.isValid) {
            put("trace_id", span.traceId)
            put("span_id", span.spanId)
        }
        errorClass?.let { put("error_class", it) }
        stackTrace?.let { put("stack_trace", it) }
    }.toString()

    /** The record gets the IDs of the current span. */
    fun export(telemetry: OpenTelemetry) {
        val record = telemetry.logsBridge.get(LOG_SCOPE).logRecordBuilder()
            .setTimestamp(time).setSeverity(severity()).setSeverityText(level.levelStr).setBody(message)
            .setAttribute(stringKey(LOGGER_ATTRIBUTE), logger)
        errorClass?.let { record.setAttribute(stringKey("exception.type"), it) }
        stackTrace?.let { record.setAttribute(stringKey("exception.stacktrace"), it) }
        record.emit()
    }

    private fun severity() = when (level) {
        Level.ERROR -> Severity.ERROR
        Level.WARN -> Severity.WARN
        else -> Severity.INFO
    }

    private companion object {
        val textTime: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss.SSS").withZone(ZoneId.systemDefault())
    }
}

/**
 * Lets the same warning or error through at most 10 times in 1 minute, and counts the others. A client can cause an error with
 * each request, and the lines must not fill the disk.
 */
internal class RepetitionLimit<E : Any>(private val time: TimeSource = TimeSource.Monotonic) {
    private class Window<E>(val entry: E, val start: TimeMark) {
        var count = 0
        var skipped = 0
    }

    /** The windows that ended with skipped entries. */
    private val ended = mutableListOf<Window<E>>()

    private val windows = object : LinkedHashMap<String, Window<E>>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: Map.Entry<String, Window<E>>): Boolean {
            if (size <= MAX_KEYS) return false
            if (eldest.value.skipped > 0) ended += eldest.value
            return true
        }
    }

    /** Returns `false` when the entry must not appear. */
    @Synchronized
    fun tryAcquire(key: String, entry: E): Boolean {
        val old = windows[key]?.takeUnless { endIfOver(key, it) }
        val window = old ?: Window(entry, time.markNow()).also { windows[key] = it }
        if (window.count == MAX_LINES) {
            window.skipped++
            return false
        }
        window.count++
        return true
    }

    /**
     * Returns the first entry and the number of the skipped ones, one time for each minute that is over.
     *
     * @param all also for the minutes that aren't over
     */
    @Synchronized
    fun takeSkipped(all: Boolean = false): List<Pair<E, Int>> {
        for ((key, window) in windows.entries.map { it.key to it.value }) endIfOver(key, window, all)
        return ended.map { it.entry to it.skipped }.also { ended.clear() }
    }

    @Synchronized
    fun clear() {
        windows.clear()
        ended.clear()
    }

    private fun endIfOver(key: String, window: Window<E>, force: Boolean = false): Boolean {
        if (!force && window.start.elapsedNow() < WINDOW) return false
        windows -= key
        if (window.skipped > 0) ended += window
        return true
    }

    private companion object {
        const val MAX_LINES = 10
        val WINDOW = 1.minutes

        /** The number of different entries that the limit knows. */
        const val MAX_KEYS = 1_000
    }
}
