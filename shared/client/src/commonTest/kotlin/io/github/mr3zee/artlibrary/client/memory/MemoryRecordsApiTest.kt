package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.suite.RecordsApiSuite
import io.github.mr3zee.artlibrary.client.suite.assertError
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.RecordLimits
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.validateManualRecord
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import io.github.mr3zee.artlibrary.domain.RecordDetails as DomainDetails

class MemoryRecordsApiTest : RecordsApiSuite() {
    private val allWings = Wing.entries.toSet()
    private val film = RecordDetails.Film()

    override val png = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)

    override fun newGateway(mode: RegistrationMode) =
        InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode, clock = clock, openWings = allWings)

    override fun run(test: suspend () -> Unit) = runTest { test() }

    @Test
    fun demoHasRecordsOfEachKind() = runTest {
        val gateway = InMemoryGateway(openWings = allWings)
        val records = gateway.state.records.values.toList()
        assertEquals(mapOf(ItemKind.FILM to 41, ItemKind.SERIES to 13, ItemKind.GAME to 61), records.groupingBy { it.kind }.eachCount())
        assertEquals(records.size, records.map { it.data.title }.distinct().size)
        for (record in records) {
            assertEquals(Validation.Valid(record.data), validateManualRecord(record.data), record.data.title)
            assertEquals(2, record.cover?.dominantColors?.size)
        }
        val seasons = records.mapNotNull { it.data.details as? DomainDetails.Series }.map { series -> series.seasons.count { it.number > 0 } }
        assertEquals(1 to 40, seasons.min() to seasons.max())
        assertEquals(12, seasons.count { it in 1..20 })
        val platforms = records.mapNotNull { it.data.details as? DomainDetails.Game }.flatMap { it.editions }.map { it.platform }
        assertEquals(GamePlatform.entries.toSet(), platforms.toSet())

        val found = gateway.records.search(ItemKind.FILM, "angstrom").records.single()
        assertFalse(found.manual)
        assertEquals(found, gateway.records.get(found.id))
        assertError(403, ApiErrorCode.FORBIDDEN, ApiErrorReason.OTHER_CREATOR) { gateway.records.updateManual(found.id, ManualRecordRequest("Mine", details = film)) }
    }

    @Test
    fun closedWingDoesNotExist() = runTest {
        val gateway = InMemoryGateway(openWings = setOf(Wing.BOOKS, Wing.VIDEO))
        assertTrue(gateway.records.search(ItemKind.SERIES, "brass").records.isNotEmpty())
        val game = ManualRecordRequest("Game", details = RecordDetails.Game())
        assertError(404, ApiErrorCode.NOT_FOUND) { gateway.records.search(ItemKind.GAME, "moth") }
        assertError(404, ApiErrorCode.NOT_FOUND) { gateway.records.get("game-1") }
        assertError(404, ApiErrorCode.NOT_FOUND) { gateway.records.createManual(game) }
        assertError(404, ApiErrorCode.NOT_FOUND) { gateway.records.updateManual("game-1", game) }
        assertError(404, ApiErrorCode.NOT_FOUND) { gateway.records.ownPlatforms() }
        assertError(404, ApiErrorCode.NOT_FOUND) { InMemoryGateway().records.search(ItemKind.FILM, "moth") }
    }

    @Test
    fun accountHasALimitPerDay() = runTest {
        val gateway = InMemoryGateway(clock = clock, openWings = allWings)
        val request = ManualRecordRequest("Film", details = film)
        repeat(RecordLimits.MAX_NEW_RECORDS_PER_DAY) { gateway.records.createManual(request) }
        val limit = ApiErrorValues(max = RecordLimits.MAX_NEW_RECORDS_PER_DAY)
        assertError(429, ApiErrorCode.TOO_MANY_REQUESTS, ApiErrorReason.RECORDS_OF_THE_DAY, limit) { gateway.records.createManual(request) }
        assertError(429, ApiErrorCode.TOO_MANY_REQUESTS, ApiErrorReason.RECORDS_OF_THE_DAY, limit) { gateway.books.createManual(ManualBookRequest("Book")) }
        clock.advance(1.days)
        assertIs<RecordDetails.Film>(gateway.records.createManual(request).details)
    }
}
