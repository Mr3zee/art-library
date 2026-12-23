package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.core.CatalogException.Kind
import io.github.mr3zee.artlibrary.catalog.source.BookSource
import io.github.mr3zee.artlibrary.domain.Isbn13
import kotlin.time.Duration

/** @param sources in the order in which a lookup asks them */
internal class SourceQueries(private val sources: List<BookSource>) {
    suspend fun findByIsbn(isbn: Isbn13, budget: SourceBudget): SourceEdition {
        var allAnswered = true
        for (source in sources) {
            when (val answer = budget.ask(source.name, isLast = source == sources.last()) { source.findByIsbn(isbn) }) {
                is Answer.Value -> answer.value?.let { return it }
                Answer.Unavailable -> allAnswered = false
            }
            // The next source can't answer. This also happens when the first source has a long queue. Its edition
            // is better, and the user can try again.
            if (budget.left == Duration.ZERO) {
                allAnswered = false
                break
            }
        }
        if (allAnswered) notFound("No edition has the ISBN $isbn.")
        unavailable("A source of book data doesn't answer. Try again later.")
    }

    suspend fun findByKey(source: EditionSource, key: String, budget: SourceBudget): SourceEdition {
        val client = sources.find { it.source == source }
            ?: throw CatalogException(Kind.CONFLICT, "This instance doesn't use this book source.")
        return when (val answer = budget.ask(client.name) { client.findByKey(key) }) {
            is Answer.Value -> answer.value ?: notFound("The source doesn't have this edition.")
            Answer.Unavailable -> unavailable("${client.name} doesn't answer. Try again later.")
        }
    }

    suspend fun search(words: String, limit: Int, budget: SourceBudget): List<Candidate> {
        val found = mutableListOf<Candidate>()
        var anyAnswered = false
        for (source in sources) {
            if (found.size >= limit) break
            val answer = budget.ask(source.name, isLast = source == sources.last()) { source.search(words, limit) }
            if (answer is Answer.Value) {
                anyAnswered = true
                val known = found.mapNotNullTo(mutableSetOf()) { it.isbn13 }
                found += answer.value.filter { it.isbn13 == null || it.isbn13 !in known }
            }
        }
        if (!anyAnswered) unavailable("No source of book data answers. Try again later.")
        return found.take(limit)
    }
}

private fun unavailable(message: String): Nothing = throw CatalogException(Kind.UNAVAILABLE, message)
