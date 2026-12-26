package io.github.mr3zee.artlibrary.client.memory

import kotlin.time.Duration.Companion.hours

/** Adds accounts without a library until the instance has [count] accounts. The ledger of the administrator then has strips in each state. */
internal fun InMemoryGateway.addManyReaders(count: Int) {
    for (number in state.accounts.size + 1..count) {
        val reader = state.createAccount("reader$number", InMemoryGateway.DEMO_PASSWORD, "Reader $number")
        if (number % 5 == 0) reader.isOff = true
        else if (number % 4 == 0) reader.passwordLink = "demo-$number" to state.clock.now().withoutNanos() + 1.hours
        if (number % 3 == 0) memoryFriends.disabledAccounts += reader.account.id
    }
}
