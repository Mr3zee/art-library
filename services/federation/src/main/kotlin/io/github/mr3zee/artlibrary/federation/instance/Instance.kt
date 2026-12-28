package io.github.mr3zee.artlibrary.federation.instance

import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.domain.DomainPattern
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.federation.AccountRuleTable
import io.github.mr3zee.artlibrary.federation.ChangeLock
import io.github.mr3zee.artlibrary.federation.ErrorKind
import io.github.mr3zee.artlibrary.federation.InstanceTable
import io.github.mr3zee.artlibrary.federation.PeerRuleTable
import io.github.mr3zee.artlibrary.federation.fail
import io.github.mr3zee.artlibrary.federation.invalid
import io.github.mr3zee.artlibrary.federation.notFound
import io.github.mr3zee.artlibrary.federation.orInvalid
import io.github.mr3zee.artlibrary.federation.parseId
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import org.slf4j.LoggerFactory

enum class FederationMode { OFF, OPEN, ALLOWLIST }

internal enum class RuleList { BLOCK, ALLOW }

internal class InstanceRule(val id: Uuid, val list: RuleList, val pattern: DomainPattern)

internal class InstanceState(val mode: FederationMode, val rules: List<InstanceRule>) {
    private val blocked = Names(RuleList.BLOCK)
    private val allowed = Names(RuleList.ALLOW)

    /** The block list wins in each mode. */
    fun allows(domain: String): Boolean =
        mode != FederationMode.OFF && domain !in blocked && (mode == FederationMode.OPEN || domain in allowed)

    /** Finds a domain without a look at each entry. */
    private inner class Names(list: RuleList) {
        private val exact = rules.filter { it.list == list && !it.pattern.withSubdomains }.map { it.pattern.domain }.toSet()
        private val complete = rules.filter { it.list == list && it.pattern.withSubdomains }.map { it.pattern.domain }.toSet()

        operator fun contains(domain: String) = domain in exact || domainAndParents(domain).any(complete::contains)
    }
}

/** `a.b.example` is under `b.example` and `example`. */
internal fun domainAndParents(domain: String): List<String> =
    generateSequence(domain) { it.substringAfter('.', "").ifEmpty { null } }.toList()

/** The rules of the administrator. `instance_settings.proto` has the rules of each call. */
internal class Instance private constructor(
    private val database: ServiceDatabase,
    val domain: String?,
    state: InstanceState,
) {
    /** A copy for the check of each call of another instance. A change is first in the database. */
    @Volatile
    private var copy = state

    /** The copy never goes back to an older state. */
    private val changes = ChangeLock()

    /** A change failed. The database can have it, for example when the connection broke during the commit. */
    @Volatile
    private var isUnclear = false

    /** Answers from memory. */
    fun allows(other: String): Boolean = copy.allows(other)

    private suspend fun change(block: JdbcTransaction.() -> InstanceState): InstanceState =
        changes.withLock {
            isUnclear = true
            database.write(block).also(::use)
        }

    /** It also becomes the copy, so the calls of other instances always follow the state that the administrator sees. */
    suspend fun state(): InstanceState = changes.withLock { database.query { readState() }.also(::use) }

    private fun use(state: InstanceState) {
        copy = state
        isUnclear = false
    }

    /** Loads the state again after a change with an unclear end. */
    suspend fun repair() {
        if (isUnclear) state()
    }

    suspend fun setMode(mode: FederationMode): InstanceState = change {
        if (mode != FederationMode.OFF) requireDomain()
        InstanceTable.update { it[InstanceTable.mode] = mode }
        readState()
    }.also { log.info("The administrator set the federation mode of this instance to {}.", mode) }

    suspend fun addRule(list: RuleList, patternText: String): InstanceState {
        val pattern = DomainPattern.parse(patternText).orInvalid()
        // The parser trims, and the contract accepts no other form.
        if (pattern.toString() != patternText) invalid("The entry has spaces.")
        if (domain != null && pattern.matches(domain)) invalid("The entry has the domain of this instance.", Refusal(RefusalReason.OWN_DOMAIN))
        return change {
            // One change of the lists at a time, because of the limit.
            InstanceTable.selectAll().forUpdate().forEach { _ -> }
            val isPresent = PeerRuleTable.selectAll()
                .where { (PeerRuleTable.list eq list) and (PeerRuleTable.pattern eq patternText) }.count() > 0
            if (!isPresent) {
                if (PeerRuleTable.selectAll().count() >= MAX_RULES) {
                    fail(ErrorKind.LIMIT_REACHED, "The two lists have $MAX_RULES entries.", Refusal(RefusalReason.RULES_FULL, max = MAX_RULES))
                }
                PeerRuleTable.insert {
                    it[id] = Uuid.random()
                    it[PeerRuleTable.list] = list
                    it[PeerRuleTable.pattern] = patternText
                }
            }
            readState()
        }
    }

    suspend fun removeRule(ruleId: String): InstanceState = change {
        val id = parseId(ruleId)
        if (id == null || PeerRuleTable.deleteWhere { PeerRuleTable.id eq id } == 0) notFound("This entry doesn't exist.")
        readState()
    }

    suspend fun disabledAccounts(): List<Uuid> = database.query { disabledAccountIds().toList() }

    suspend fun setAccountFederation(accountId: Uuid, isEnabled: Boolean) = database.write {
        if (isEnabled) AccountRuleTable.deleteWhere { AccountRuleTable.accountId eq accountId }
        else AccountRuleTable.insertIgnore { it[AccountRuleTable.accountId] = accountId }
        Unit
    }

    fun requireDomain(): String =
        domain ?: fail(ErrorKind.WRONG_STATE, "This instance has no domain. Set FEDERATION_DOMAIN first.", RefusalReason.NO_DOMAIN)

    // The functions below need a transaction.

    fun disabledAccountIds(): Set<Uuid> = AccountRuleTable.selectAll().map { it[AccountRuleTable.accountId] }.toSet()

    /** Without a domain in the call: is contact with some other instance possible? */
    fun allowsOtherInstances(accountId: Uuid): Boolean = readMode() != FederationMode.OFF && !isDisabled(accountId)

    /** The rules for all domains. Read them one time for many domains. */
    fun contactRules(accountId: Uuid): (other: String) -> Boolean {
        val isDisabled = isDisabled(accountId)
        val state = readState()
        return { !isDisabled && state.allows(it) }
    }

    fun allowsContact(accountId: Uuid, other: String): Boolean = contactRules(accountId)(other)

    fun isDisabled(accountId: Uuid): Boolean =
        AccountRuleTable.selectAll().where { AccountRuleTable.accountId eq accountId }.count() > 0

    companion object {
        private const val MAX_RULES = 10_000
        private val log = LoggerFactory.getLogger(Instance::class.java)

        /** @throws StartupException when the database has another domain */
        suspend fun open(database: ServiceDatabase, domain: String?, firstMode: FederationMode): Instance = database.write {
            val stored = InstanceTable.selectAll().singleOrNull()
            val storedDomain = stored?.get(InstanceTable.domain)
            if (storedDomain != null && storedDomain != domain) {
                throw StartupException(
                    "FEDERATION_DOMAIN must be $storedDomain, but it is ${domain ?: "not set"}. " +
                        "The friends on other instances know the old address, so the domain can't change.",
                )
            }
            if (stored == null) {
                InstanceTable.insert {
                    it[InstanceTable.domain] = domain
                    it[mode] = if (domain == null) FederationMode.OFF else firstMode
                }
            } else if (storedDomain == null && domain != null) {
                InstanceTable.update {
                    it[InstanceTable.domain] = domain
                    it[mode] = firstMode
                }
            }
            Instance(database, domain, readState())
        }

        private fun readMode(): FederationMode = InstanceTable.selectAll().single()[InstanceTable.mode]

        private fun readRules(): List<InstanceRule> = PeerRuleTable.selectAll().orderBy(PeerRuleTable.sequence).map {
            val pattern = DomainPattern.parse(it[PeerRuleTable.pattern]) as Validation.Valid
            InstanceRule(it[PeerRuleTable.id], it[PeerRuleTable.list], pattern.value)
        }

        private fun readState() = InstanceState(readMode(), readRules())
    }
}
