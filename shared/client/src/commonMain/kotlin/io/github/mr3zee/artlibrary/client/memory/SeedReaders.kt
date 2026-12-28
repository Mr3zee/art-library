package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.domain.AccountLimits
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

/** Adds a reader who can sign in and one who can't. Both have the longest names that the server allows. */
internal fun InMemoryGateway.addLongNames() {
    for (end in listOf("a", "b")) {
        val userName = "long_name".padEnd(AccountLimits.USER_NAME_MAX_LENGTH - 1, 'm') + end
        val displayName = "Wilhelmina Maximiliana Montgomery ".repeat(2).take(AccountLimits.DISPLAY_NAME_MAX_LENGTH - 1) + end
        state.createAccount(userName, InMemoryGateway.DEMO_PASSWORD, displayName).isOff = end == "b"
    }
}
