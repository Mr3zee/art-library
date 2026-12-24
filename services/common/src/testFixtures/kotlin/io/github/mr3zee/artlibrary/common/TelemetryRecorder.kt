package io.github.mr3zee.artlibrary.common

import com.sun.net.httpserver.HttpServer
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.sdk.OpenTelemetrySdk
import java.io.ByteArrayOutputStream
import java.io.OutputStream
import java.io.PrintStream
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit

/**
 * Records everything that a service shows to the outside: the bytes of the export and the console. It uses the telemetry of
 * [runService] and a real HTTP endpoint, so a test sees each field, also an unknown one.
 *
 * @param settings environment variables, for example `LOG_FORMAT`
 */
class TelemetryRecorder(service: String, vararg settings: Pair<String, String>) : AutoCloseable {
    private class Export(val signal: String, val content: ByteArray)

    private val exports = CopyOnWriteArrayList<Export>()
    private val endpoint = HttpServer.create(InetSocketAddress(LOOPBACK, 0), 0).apply {
        createContext("/v1/") { exchange ->
            exports += Export(exchange.requestURI.path.removePrefix("/v1/"), exchange.requestBody.readBytes())
            exchange.sendResponseHeaders(200, -1)
            exchange.close()
        }
        start()
    }
    private val consoleBytes = ByteArrayOutputStream()
    private val out = System.out
    private val err = System.err
    private val sdk: OpenTelemetrySdk

    val telemetry: OpenTelemetry get() = sdk

    init {
        // The entries of earlier tests in this JVM have no effect: they use up no limit, and their summaries don't appear here.
        ServiceLog.forgetRepetitions()
        System.setOut(PrintStream(Copy(out), true))
        System.setErr(PrintStream(Copy(err), true))
        val endpointUrl = "http://$LOOPBACK:${endpoint.address.port}"
        val environment = Environment(mapOf("OTEL_EXPORTER_OTLP_ENDPOINT" to endpointUrl, *settings))
        sdk = startTelemetry(service, environment)
    }

    /** The lines of the console until now. */
    val console: List<String> get() = synchronized(consoleBytes) { consoleBytes.toString(Charsets.UTF_8) }.lines()

    /** Returns the exported bytes of `traces`, `metrics`, or `logs` as text. A text value is readable in them. */
    fun exported(signal: String): String {
        val flushes = listOf(
            sdk.sdkTracerProvider.forceFlush(), sdk.sdkMeterProvider.forceFlush(), sdk.sdkLoggerProvider.forceFlush(),
        )
        flushes.forEach { it.join(20, TimeUnit.SECONDS) }
        return exports.filter { it.signal == signal }.joinToString("\n") { it.content.toString(Charsets.ISO_8859_1) }
    }

    /** Returns each place where one of [secrets] is, as `<place>: <name of the secret>: <text around it>`. */
    fun leaks(secrets: Map<String, String>): List<String> {
        val places = listOf("traces", "metrics", "logs").associateWith(::exported) + ("console" to console.joinToString("\n"))
        return places.flatMap { (place, text) ->
            secrets.flatMap { (name, secret) ->
                Regex.fromLiteral(secret).findAll(text).map { match ->
                    val around = text.substring((match.range.first - 70).coerceAtLeast(0), (match.range.last + 30).coerceAtMost(text.length))
                    "$place: $name: ${around.replace(Regex("[^\\x20-\\x7e]+"), "|")}"
                }
            }
        }.distinct()
    }

    override fun close() {
        System.setOut(out)
        System.setErr(err)
        sdk.close()
        endpoint.stop(0)
    }

    private inner class Copy(private val target: OutputStream) : OutputStream() {
        override fun write(b: Int) = write(byteArrayOf(b.toByte()), 0, 1)

        override fun write(b: ByteArray, off: Int, len: Int) {
            synchronized(consoleBytes) { consoleBytes.write(b, off, len) }
            target.write(b, off, len)
        }

        override fun flush() = target.flush()
    }
}
