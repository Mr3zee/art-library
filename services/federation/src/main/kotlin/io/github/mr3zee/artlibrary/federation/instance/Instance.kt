package io.github.mr3zee.artlibrary.federation.instance

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.domain.DomainPattern
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.federation.AccountRuleTable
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
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update

enum class FederationMode { OFF, OPEN, ALLOWLIST }

internal enum class RuleList { BLOCK, ALLOW }

internal class InstanceRule(val id: Uuid, val list: RuleList, val pattern: DomainPattern)

internal class InstanceState(val mode: FederationMode, val rules: List<InstanceRule>)

/** The rules of the administrator. `instance_settings.proto` has the rules of each call. */
internal class Instance private constructor(private val database: ServiceDatabase, val domain: String?) {
    suspend fun state(): InstanceState = database.query { readState() }

    suspend fun setMode(mode: FederationMode): InstanceState = database.write {
        if (mode != FederationMode.OFF) requireDomain()
        InstanceTable.update { it[InstanceTable.mode] = mode }
        readState()
    }

    suspend fun addRule(list: RuleList, patternText: String): InstanceState {
        val pattern = DomainPattern.parse(patternText).orInvalid()
        // The parser trims, and the contract accepts no other form.
        if (pattern.toString() != patternText) invalid("The entry has spaces.")
        if (domain != null && pattern.matches(domain)) invalid("The entry has the domain of this instance.")
        return database.write {
            // One change of the lists at a time, because of the limit.
            InstanceTable.selectAll().forUpdate().forEach { _ -> }
            val isPresent = PeerRuleTable.selectAll()
                .where { (PeerRuleTable.list eq list) and (PeerRuleTable.pattern eq patternText) }.count() > 0
            if (!isPresent) {
                if (PeerRuleTable.selectAll().count() >= MAX_RULES) {
                    fail(ErrorKind.LIMIT_REACHED, "The two lists have $MAX_RULES entries.")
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

    suspend fun removeRule(ruleId: String): InstanceState = database.write {
        val id = parseId(ruleId)
        if (id == null || PeerRuleTable.deleteWhere { PeerRuleTable.id eq id } == 0) notFound("This entry doesn't exist.")
        readState()
    }

    suspend fun disabledAccounts(): List<Uuid> =
        database.query { AccountRuleTable.selectAll().map { it[AccountRuleTable.accountId] } }

    suspend fun setAccountFederation(accountId: Uuid, isEnabled: Boolean) = database.write {
        if (isEnabled) AccountRuleTable.deleteWhere { AccountRuleTable.accountId eq accountId }
        else AccountRuleTable.insertIgnore { it[AccountRuleTable.accountId] = accountId }
        Unit
    }

    fun requireDomain(): String =
        domain ?: fail(ErrorKind.WRONG_STATE, "This instance has no domain. Set FEDERATION_DOMAIN first.")

    // The functions below need a transaction.

    /** Without a domain in the call: is contact with some other instance possible? */
    fun allowsOtherInstances(accountId: Uuid): Boolean = readMode() != FederationMode.OFF && !isDisabled(accountId)

    fun allowsContact(accountId: Uuid, other: String): Boolean {
        val mode = readMode()
        if (mode == FederationMode.OFF || isDisabled(accountId)) return false
        val lists = readRules().filter { it.pattern.matches(other) }.map { it.list }.toSet()
        return RuleList.BLOCK !in lists && (mode == FederationMode.OPEN || RuleList.ALLOW in lists)
    }

    private fun isDisabled(accountId: Uuid): Boolean =
        AccountRuleTable.selectAll().where { AccountRuleTable.accountId eq accountId }.count() > 0

    private fun readMode(): FederationMode = InstanceTable.selectAll().single()[InstanceTable.mode]

    private fun readRules(): List<InstanceRule> = PeerRuleTable.selectAll().orderBy(PeerRuleTable.sequence).map {
        val pattern = DomainPattern.parse(it[PeerRuleTable.pattern]) as Validation.Valid
        InstanceRule(it[PeerRuleTable.id], it[PeerRuleTable.list], pattern.value)
    }

    private fun readState() = InstanceState(readMode(), readRules())

    companion object {
        private const val MAX_RULES = 10_000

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
            Instance(database, domain)
        }
    }
}
