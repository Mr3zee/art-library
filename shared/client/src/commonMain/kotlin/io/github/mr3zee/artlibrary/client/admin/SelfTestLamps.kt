package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.federation.SelfTestCheck
import io.github.mr3zee.artlibrary.api.federation.SelfTestOutcome
import io.github.mr3zee.artlibrary.api.federation.SelfTestReason
import io.github.mr3zee.artlibrary.api.federation.SelfTestReport

enum class LampLight { DARK, GREEN, YELLOW, RED }

/** @property outcome `null` when the current results don't have this check */
data class Lamp(val check: SelfTestCheck, val light: LampLight, val outcome: SelfTestOutcome? = null, val reason: SelfTestReason? = null)

/** One lamp for each check that this app knows, always in the same order. Without a [report], all are dark. */
internal fun lampsOf(report: SelfTestReport?): List<Lamp> =
    SelfTestCheck.entries.filter { it != SelfTestCheck.UNKNOWN }.map { check ->
        val result = report?.results?.find { it.check == check }
        Lamp(check, lightOf(result?.outcome), result?.outcome, result?.reason)
    }

/** Only [SelfTestOutcome.OK] is a success. What nobody checked from the outside stays dark. */
internal fun lightOf(outcome: SelfTestOutcome?): LampLight = when (outcome) {
    SelfTestOutcome.OK -> LampLight.GREEN
    SelfTestOutcome.WARNING -> LampLight.YELLOW
    SelfTestOutcome.FAILED -> LampLight.RED
    SelfTestOutcome.NOT_CHECKED, SelfTestOutcome.PRIVATE_ADDRESS, SelfTestOutcome.UNKNOWN, null -> LampLight.DARK
}
