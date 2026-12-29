package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.domain.AccountLimits
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours

private val NAMES = listOf(
    "Ada", "Agnes", "Alma", "Anton", "Arthur", "Beatrice", "Bruno", "Carl", "Cecilia", "Clara", "Conrad", "Dora", "Edith", "Edmund", "Ella", "Emil", "Felix", "Flora", "Frida",
    "George", "Greta", "Hanna", "Henry", "Hugo", "Ida", "Irene", "Jacob", "Johanna", "Julia", "Karl", "Laura", "Leo", "Louis", "Lydia", "Magnus", "Marta", "Matilda", "Max", "Mina",
    "Nora", "Olga", "Oscar", "Otto", "Paula", "Peter", "Robert", "Rosa", "Ruth", "Selma", "Stella", "Theo", "Thomas", "Tilda", "Victor", "Vera", "Walter", "Wanda",
)

/** Adds accounts without a library until the instance has [count] accounts. The ledger of the administrator then has strips in each state. */
internal fun InMemoryGateway.addManyReaders(count: Int) {
    lookIntoLedger()
    for (number in state.accounts.size + 1..count) {
        addReader(number, "reader$number", "Reader $number")
    }
}

/** Adds accounts without a library whose user names start with many letters. The last one starts with a digit. */
internal fun InMemoryGateway.addNamedReaders() {
    lookIntoLedger()
    NAMES.forEachIndexed { index, name -> addReader(index + 2, name.lowercase(), name) }
    addReader(NAMES.size + 2, "4th_floor", "Fourth Floor")
}

/** The administrator shut the ledger a week ago. */
private fun InMemoryGateway.lookIntoLedger() {
    state.accounts.values.first().accountsSeenAt = state.clock.now() - 7.days
}

/** Each seventh reader came after the last look into the ledger. */
private fun InMemoryGateway.addReader(number: Int, userName: String, displayName: String) {
    val age = if (number % 7 == 0) 1.days else (30 + number).days
    val reader = state.createAccount(userName, InMemoryGateway.DEMO_PASSWORD, displayName, state.clock.now() - age)
    if (number % 5 == 0) reader.isOff = true
    else if (number % 4 == 0) reader.passwordLink = "demo-$number" to state.clock.now().withoutNanos() + 1.hours
    if (number % 3 == 0) memoryFriends.disabledAccounts += reader.account.id
}

/** Adds a reader who can sign in and one who can't. Both have the longest names that the server allows. */
internal fun InMemoryGateway.addLongNames() {
    for (end in listOf("a", "b")) {
        val userName = "long_name".padEnd(AccountLimits.USER_NAME_MAX_LENGTH - 1, 'm') + end
        val displayName = "Wilhelmina Maximiliana Montgomery ".repeat(2).take(AccountLimits.DISPLAY_NAME_MAX_LENGTH - 1) + end
        state.createAccount(userName, InMemoryGateway.DEMO_PASSWORD, displayName).isOff = end == "b"
    }
}
