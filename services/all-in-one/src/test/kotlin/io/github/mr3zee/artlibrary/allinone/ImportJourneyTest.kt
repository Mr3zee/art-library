package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.allinone.ImportClient.Companion.row
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.export.ArchiveImportState
import io.github.mr3zee.artlibrary.api.export.ArchiveImports
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.common.TelemetryRecorder
import io.github.mr3zee.artlibrary.sync.v1.EntryState
import java.io.ByteArrayOutputStream
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.minutes
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json

/** An import from the file to the deletion of the account, with all services. */
class ImportJourneyTest {
    private suspend fun GatewayClient.download(privateNotes: Boolean): Map<String, String> = ByteArrayOutputStream().also { file ->
        export.export(ExportRequest(privateNotes)) { file.write(it) }
    }.toByteArray().unzip().filterKeys { it.endsWith(".json") }.mapValues { it.value.decodeToString() }

    @Test
    fun aFileBecomesADeliveryAndTheOwnerCanTakeItAlong() = TelemetryRecorder("all-in-one").use { recorder ->
        RealStack(telemetry = recorder.telemetry).use { stack ->
            runBlocking {
                val admin = stack.client().also { it.register("ann") }
                val bob = stack.client().also { it.register("bob") }
                val bobId = admin.accounts.getAccounts().accounts.single { it.userName == "bob" }.id
                ImportClient(stack, bobId).use { imports ->
                    val run = imports.import(row("1", "Canarytitle", MATILDA_ISBN, "Canaryreview", "Canarynote"), row("2", "Canaryother"))
                    assertEquals(2, run.new)
                    val delivery = imports.deliver().deliveryIds.single()
                    assertEquals(listOf(EntryState.IN_CRATE, EntryState.MATCHING), imports.entries(run).map { it.state })
                    assertEquals(listOf(delivery), bob.library.getLibrary().deliveries.map { it.id })
                }

                val complete = bob.download(privateNotes = true)
                val books = Json.decodeFromString<ArchiveImports>(complete.getValue("imports.json")).books
                assertEquals(listOf(ArchiveImportState.IN_CRATE, ArchiveImportState.MATCHING), books.map { it.state })
                assertEquals("Canarynote" to "Canaryreview", books.first().facts.run { privateNotes to reads.single().review })
                stack.clock.advance(2.minutes)
                assertTrue(bob.download(privateNotes = false).values.none { "Canarynote" in it })
                assertFalse(admin.download(privateNotes = true).values.any { "Canary" in it })

                admin.accounts.setState(bobId, AccountState.OFF)
                admin.accounts.delete(bobId)
                waitUntil { admin.accounts.getAccounts().unfinishedDeletions == 0 }
                val left = stack.storedData().filterKeys { it.startsWith("sync.") }.filterValues { rows -> rows.any { "Canary" in it || bobId in it } }
                assertEquals(setOf("sync.deleted_account"), left.keys)
            }
        }
        val secrets = listOf("Canarytitle", "Canaryother", "Canaryreview", "Canarynote").associateWith { it }
        assertEquals("", recorder.leaks(secrets).joinToString("\n"))
    }
}
