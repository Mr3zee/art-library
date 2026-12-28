package io.github.mr3zee.artlibrary.library.collection

import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.DeliveryLineTable
import io.github.mr3zee.artlibrary.library.DeliveryTable
import io.github.mr3zee.artlibrary.library.toKotlin
import io.github.mr3zee.artlibrary.library.toSql
import kotlin.time.Instant
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.anyFrom
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.inSubQuery
import org.jetbrains.exposed.v1.core.max
import org.jetbrains.exposed.v1.jdbc.batchInsert
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update

/**
 * The deliveries of one wing, inside a transaction. It never returns a delivery of another account or of another wing. The package `library.sharing`
 * must not use it.
 */
internal class AccountDeliveries(private val accountId: Uuid, private val wing: Wing) {
    /** @property changed the ones that the call changed and that still exist. @property order `null` when nothing changed */
    class Changes(val changed: List<Delivery>, val order: List<Uuid>?)

    private val changedIds = mutableSetOf<Uuid>()
    private val newItemIds = mutableSetOf<Uuid>()

    fun all(): List<Delivery> = read(isOwn())

    private fun isOwn(): Op<Boolean> = DeliveryTable.isIn(accountId, wing)

    private fun read(condition: Op<Boolean>): List<Delivery> {
        val rows = DeliveryTable.selectAll().where { condition }.orderBy(DeliveryTable.turn).toList()
        // Most of the time, nothing waits.
        if (rows.isEmpty()) return emptyList()
        val lines = DeliveryLineTable.selectAll()
            .where { DeliveryLineTable.deliveryId eq anyFrom(rows.map { it[DeliveryTable.id] }) }
            .orderBy(DeliveryLineTable.position)
            .groupBy({ it[DeliveryLineTable.deliveryId] }) { it.toLine() }
        return rows.map {
            val id = it[DeliveryTable.id]
            Delivery(id, it[DeliveryTable.ready], it[DeliveryTable.createdAt].toKotlin(), lines[id].orEmpty())
        }
    }

    /** A delivery of another account is as missing as an unknown one. */
    fun delivery(id: Uuid): Delivery = read(isOwn() and (DeliveryTable.id eq id)).singleOrNull() ?: deliveryNotFound()

    fun withKey(key: String): Uuid? =
        DeliveryTable.select(DeliveryTable.id).where { isOwn() and (DeliveryTable.key eq key) }.singleOrNull()?.get(DeliveryTable.id)

    /** Marks a delivery as changed, so that the answer has it. */
    fun touch(id: Uuid) {
        changedIds += id
    }

    fun insert(id: Uuid, key: String, createdAt: Instant, texts: List<String>) {
        touch(id)
        val lastTurn = nextTurn()
        DeliveryTable.insert {
            it[DeliveryTable.id] = id
            it[DeliveryTable.accountId] = this@AccountDeliveries.accountId
            it[DeliveryTable.wing] = this@AccountDeliveries.wing
            it[DeliveryTable.key] = key
            it[turn] = lastTurn
            it[DeliveryTable.createdAt] = createdAt.toSql()
        }
        DeliveryLineTable.batchInsert(texts.withIndex(), shouldReturnGeneratedValues = false) { (index, text) ->
            this[DeliveryLineTable.id] = Uuid.random()
            this[DeliveryLineTable.deliveryId] = id
            this[DeliveryLineTable.position] = index
            this[DeliveryLineTable.text] = text
            this[DeliveryLineTable.state] = DeliveryLineState.OPEN
        }
    }

    private fun nextTurn(): Long {
        val last = DeliveryTable.turn.max()
        return (DeliveryTable.select(last).where { isOwn() }.single()[last] ?: -1) + 1
    }

    fun moveToEnd(id: Uuid) {
        touch(id)
        val lastTurn = nextTurn()
        DeliveryTable.update({ DeliveryTable.id eq id }) { it[turn] = lastTurn }
    }

    /** Stores the text, the state, the record, and the item of [line]. */
    fun update(deliveryId: Uuid, line: DeliveryLine) {
        touch(deliveryId)
        line.itemId?.let(newItemIds::add)
        DeliveryLineTable.update({ DeliveryLineTable.id eq line.id }) {
            it[text] = line.text
            it[state] = line.state
            it[kind] = line.kind
            it[recordId] = line.recordId
            it[itemId] = line.itemId
        }
    }

    fun delete(deliveryId: Uuid, lines: List<DeliveryLine>) {
        touch(deliveryId)
        DeliveryLineTable.deleteWhere { id eq anyFrom(lines.map { it.id }) }
    }

    /** The item got its place in another way, so nothing waits for it any more. */
    fun deleteWaiting(kind: ItemKind, recordId: Uuid) = deleteLines(
        (DeliveryLineTable.recordId eq recordId) and (DeliveryLineTable.kind eq kind) and (DeliveryLineTable.state eq DeliveryLineState.FOUND),
    )

    /** The user changed these items, so "Bring them back" leaves them in the library (P-269). The items that this call made don't count. */
    fun forgetWaysBackOf(itemIds: List<Uuid>) {
        val changed = itemIds - newItemIds
        if (changed.isNotEmpty()) deleteLines(DeliveryLineTable.itemId eq anyFrom(changed))
    }

    private fun deleteLines(condition: Op<Boolean>) {
        val own = condition and (DeliveryLineTable.deliveryId inSubQuery DeliveryTable.select(DeliveryTable.id).where { isOwn() })
        val deliveries = DeliveryLineTable.select(DeliveryLineTable.deliveryId).where { own }.mapTo(mutableSetOf()) { it[DeliveryLineTable.deliveryId] }
        if (deliveries.isEmpty()) return
        changedIds += deliveries
        DeliveryLineTable.deleteWhere { own }
    }

    /** Deletes each changed delivery without a line. Without an open line, the search of a delivery is complete (P-271). */
    fun finishChange(): Changes {
        if (changedIds.isEmpty()) return Changes(emptyList(), order = null)
        for (delivery in all()) {
            if (delivery.id !in changedIds) continue
            if (delivery.lines.isEmpty()) DeliveryTable.deleteWhere { id eq delivery.id }
            else if (!delivery.ready && delivery.lines.none { it.state == DeliveryLineState.OPEN }) {
                DeliveryTable.update({ DeliveryTable.id eq delivery.id }) { it[ready] = true }
            }
        }
        val now = all()
        return Changes(now.filter { it.id in changedIds }, now.map { it.id })
    }
}

private fun ResultRow.toLine() = DeliveryLine(
    id = this[DeliveryLineTable.id],
    text = this[DeliveryLineTable.text],
    state = this[DeliveryLineTable.state],
    kind = this[DeliveryLineTable.kind],
    recordId = this[DeliveryLineTable.recordId],
    itemId = this[DeliveryLineTable.itemId],
)
