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
import kotlin.time.Duration.Companion.minutes
import kotlin.time.TimeMark
import kotlin.time.TimeSource

private const val OWN_LOGGERS = "io.github.mr3zee.artlibrary"

/** The libraries whose messages have only the configuration and the state of the process. */
private val SAFE_LIBRARIES = listOf("org.flywaydb.", "com.zaxxer.hikari.", "io.opentelemetry.")

private const val HIDDEN = "A library reports a problem. Its message can have personal data, so only LOG_LEVEL=DEBUG shows it."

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
    private val limit = RepetitionLimit()

    override fun append(event: ILoggingEvent) {
        val settings = settings
        val error = (event.throwableProxy as? ThrowableProxy)?.throwable
        val message = safeMessage(event)
        val key = "${event.loggerName} $message ${error?.javaClass?.name}"
        val note = if (event.level.isGreaterOrEqual(Level.WARN)) limit.check(key) ?: return else ""
        val line = LogLine(event, message.oneLine() + note, error?.javaClass?.name, error?.safeStackTrace()?.take(MAX_STACK_CHARS))
        if (event.level.isGreaterOrEqual(Level.INFO)) line.export(settings.telemetry)
        val shown = if (!settings.isComplete) line
        else LogLine(event, event.formattedMessage + note, line.errorClass, error?.stackTraceToString()?.trimEnd())
        val text = when (settings.format) {
            LogFormat.TEXT -> shown.toText(settings.service)
            LogFormat.JSON -> shown.toJson(settings.service)
        }
        // One call for the complete entry, so that the entries of two threads don't mix.
        System.out.write("$text\n".toByteArray())
        System.out.flush()
    }

    internal companion object {
        @Volatile
        var settings = LogSettings("art-library", LogFormat.TEXT, isComplete = false, OpenTelemetry.noop())
    }
}

private fun safeMessage(event: ILoggingEvent): String {
    val name = event.loggerName
    val isSafe = name.startsWith("$OWN_LOGGERS.") || SAFE_LIBRARIES.any(name::startsWith)
    return if (isSafe) event.formattedMessage.orEmpty().withoutIds() else HIDDEN
}

/** The own messages have no IDs. This finds a mistake in them. */
private val ids = Regex(
    "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" + // an ID
        "|(?<![0-9a-zA-Z])[0-9a-fA-F]{64}(?![0-9a-zA-Z])" + // the key of a cover
        "|(?<![0-9])97[89](-?[0-9]){10}(?![0-9])", // an ISBN
)

private fun String.withoutIds(): String = replace(ids, "...")

/** A value with a line break can't start a new entry. */
private fun String.oneLine(): String {
    val text = if (length > MAX_MESSAGE_CHARS) take(MAX_MESSAGE_CHARS) + "..." else this
    return text.map { if (it.isISOControl()) ' ' else it }.joinToString("")
}

/** One entry of the log with all its fields. */
private class LogLine(event: ILoggingEvent, val message: String, val errorClass: String?, val stackTrace: String?) {
    val time: Instant = event.instant.truncatedTo(MILLIS)
    val level: Level = event.level
    val logger: String = event.loggerName
    val span: SpanContext = Span.current().spanContext

    fun toText(service: String): String = buildString {
        append(textTime.format(time)).append(' ').append(level.levelStr.padEnd(5)).append(" [").append(service).append("] ")
        append(logger.substringAfterLast('.'))
        if (span.isValid) append(" [trace_id=").append(span.traceId).append(" span_id=").append(span.spanId).append(']')
        append(" - ").append(message)
        stackTrace?.let { append('\n').append(it) }
    }

    fun toJson(service: String): String = buildJsonObject {
        put("time", time.toString())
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
 * Lets the same warning or error through at most 10 times in 1 minute. A client can cause an error with each request, and the
 * lines must not fill the disk.
 */
internal class RepetitionLimit(private val time: TimeSource = TimeSource.Monotonic) {
    private class Window(val start: TimeMark, var count: Int, var skipped: Int)

    private val windows = object : LinkedHashMap<String, Window>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: Map.Entry<String, Window>) = size > MAX_KEYS
    }

    /** Returns a note for the end of the line, or `null` when the line must not appear. */
    @Synchronized
    fun check(key: String): String? {
        val old = windows[key]
        val window = if (old != null && old.start.elapsedNow() < WINDOW) old else Window(time.markNow(), 0, 0).also { windows[key] = it }
        if (window.count == MAX_LINES) {
            window.skipped++
            return null
        }
        window.count++
        return when {
            window.count == MAX_LINES -> " (The log leaves out more of these entries for 1 minute.)"
            window !== old && old != null && old.skipped > 0 -> " (The log left out ${old.skipped} of these entries.)"
            else -> ""
        }
    }

    private companion object {
        const val MAX_LINES = 10
        val WINDOW = 1.minutes

        /** The number of different entries that the limit knows. */
        const val MAX_KEYS = 1_000
    }
}
