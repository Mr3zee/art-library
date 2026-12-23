package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.friends.v1.FederationMode
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.SetFederationModeRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.opentelemetry.sdk.OpenTelemetrySdk
import io.opentelemetry.sdk.metrics.SdkMeterProvider
import io.opentelemetry.sdk.metrics.data.HistogramPointData
import io.opentelemetry.sdk.metrics.data.MetricData
import io.opentelemetry.sdk.testing.exporter.InMemoryMetricReader
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.runBlocking

/** The values and the labels of the metrics about other instances. `TelemetryPrivacyTest` checks the export. */
class FederationMetricsTest {
    private val reader = InMemoryMetricReader.create()
    private val telemetry = OpenTelemetrySdk.builder().setMeterProvider(SdkMeterProvider.builder().registerMetricReader(reader).build()).build()

    private fun metrics(): Map<String, MetricData> = reader.collectAllMetrics().filter { it.name.startsWith("artlibrary.federation.") }
        .associateBy { it.name.removePrefix("artlibrary.federation.") }

    private fun MetricData.byLabel(): Map<String, Number> = data.points.associate { point ->
        val number: Number = when (point) {
            is HistogramPointData -> point.count
            is io.opentelemetry.sdk.metrics.data.LongPointData -> point.value
            is io.opentelemetry.sdk.metrics.data.DoublePointData -> point.value
            else -> error("Unknown point $point")
        }
        point.attributes.asMap().values.joinToString(" ") to number
    }

    @Test
    fun countsFriendshipsAndMessages() = runBlocking {
        val network = TestNetwork()
        val clock = TestClock()
        TestFederation("a.example", network = network, clock = clock, telemetry = telemetry).use { a ->
            TestFederation("b.example", network = network, clock = clock).use { b ->
                /** The other instance loads the key after the first answer, and then the message goes out again. */
                suspend fun settle() {
                    network.settle()
                    clock.advance(6.seconds)
                    network.settle()
                }
                val ann = a.person("ann")
                val kim = b.person("kim")
                val lee = b.person("lee")
                ann.send("kim@b.example")
                settle()
                kim.acceptFrom("ann")
                settle()
                ann.send("lee@b.example")
                settle()
                a.server.metrics.refresh()
                val states = mapOf("ACTIVE" to 1L, "PAUSED" to 0L, "CONFIRMING" to 0L, "SENT" to 1L, "RECEIVED" to 0L)
                assertEquals(states, metrics().getValue("friendships").byLabel())
                assertEquals(mapOf("" to 0L), metrics().getValue("outbox.waiting").byLabel())
                assertEquals(mapOf("" to 0.0), metrics().getValue("outbox.age").byLabel())

                a.settings.setAccountFederation(SetAccountFederationRequest { accountId = ann.owner.id; enabled = false })
                a.server.metrics.refresh()
                assertEquals(mapOf("RULE" to 0L, "ACCOUNT" to 1L, "KEY" to 0L), metrics().getValue("paused").byLabel())
                a.settings.setAccountFederation(SetAccountFederationRequest { accountId = ann.owner.id; enabled = true })
                a.settings.setFederationMode(SetFederationModeRequest { mode = FederationMode.OFF })
                a.server.metrics.refresh()
                assertEquals(mapOf("RULE" to 1L, "ACCOUNT" to 0L, "KEY" to 0L), metrics().getValue("paused").byLabel())
                assertEquals(1L, metrics().getValue("friendships").byLabel()["PAUSED"])

                // The end of the friendship can't go out.
                ann.removeFriend("kim")
                clock.advance(2.hours)
                a.server.metrics.refresh()
                assertEquals(mapOf("" to 1L), metrics().getValue("outbox.waiting").byLabel())
                assertEquals(mapOf("" to 7200.0), metrics().getValue("outbox.age").byLabel())
                assertTrue(lee.view().letters.isNotEmpty())
            }
        }
    }

    @Test
    fun eachLabelComesFromAFixedList() {
        val tls = TlsInstances(listOf("own.example", "canary.example"))
        tls.Instance("canary.example").use { other ->
            tls.Instance("own.example", telemetry).use { own ->
                runBlocking {
                    val ann = own.service.person("ann")
                    val kim = other.service.person("kim")
                    val ticket = ann.createInvite().ticket
                    kim.send("ann@own.example", ticket.code, ticket.keyId)
                    for (person in listOf(ann, kim)) person.waitFor { it.friends.size == 1 }
                    kim.owner.setBooks { listOf(FakeBook()) }
                    ann.visit(ann.friendId("kim"))
                    kim.visit(kim.friendId("ann"))
                    own.service.server.metrics.refresh()
                }
                val metrics = metrics()
                val calls = metrics.getValue("calls").byLabel().keys
                assertTrue("OUT ReadSharedLibrary OK" in calls && "IN ReadSharedLibrary OK" in calls, calls.toString())
                assertEquals(listOf(0.05, 0.25, 1.0, 2.5, 10.0, 30.0), metrics.getValue("calls").histogramData.points.first().boundaries)
                val names = Regex("[A-Z_0-9]+|GetCapabilities|(Request|Confirm|End)Friendship|ReadShared(Library|Cover)|Unknown")
                for ((name, metric) in metrics) for (point in metric.data.points) for ((label, value) in point.attributes.asMap()) {
                    assertTrue(names.matches(value.toString()), "$name: $label=$value")
                }
            }
        }
    }
}
