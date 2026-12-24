import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse

class ClientMessagesTest {
    private fun generate(vararg messages: Pair<String, String>) =
        clientMessagesOf(messages.joinToString(",", "{\"\$schema\": \"x\",", "}") { (name, text) -> "\"$name\": \"$text\"" })

    @Test
    fun `a message is a function with typed parameters`() {
        val code = generate(
            "client.card.name-changed" to "Your name isn't new.",
            "client.list.waiting" to "{name}: {count, plural, one {# line of {name}} other {# lines}}, {max, number}",
            "desk.title" to "Not for a view model",
        )
        assertContains(code, "fun cardNameChanged() = Message(\"client.card.name-changed\")")
        assertContains(code, "fun listWaiting(name: String, count: Int, max: Int) = Message(\"client.list.waiting\", \"name\" to name, \"count\" to count, \"max\" to max)")
        assertFalse("desk" in code)
    }

    @Test
    fun `a wrong message stops the build`() {
        for (text in listOf("{name", "{count, plural, one {# line}}", "{kind, select, a {A} other {B}}", "{day, date}", "{a} {a, number}")) {
            assertFailsWith<IllegalStateException>(text) { generate("client.card.wrong" to text) }
        }
        assertFailsWith<IllegalStateException> { generate("client.a.b-c" to "One", "client.a.b.c" to "Two") }
    }
}
