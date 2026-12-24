import com.ibm.icu.text.MessagePattern
import com.ibm.icu.text.MessagePattern.ArgType
import com.ibm.icu.text.MessagePattern.Part
import groovy.json.JsonSlurper
import org.gradle.api.DefaultTask
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.file.RegularFileProperty
import org.gradle.api.tasks.CacheableTask
import org.gradle.api.tasks.InputFile
import org.gradle.api.tasks.OutputDirectory
import org.gradle.api.tasks.PathSensitive
import org.gradle.api.tasks.PathSensitivity
import org.gradle.api.tasks.TaskAction

/** Makes the object `ClientMessages` with a function for each message whose name starts with `client.`. */
@CacheableTask
abstract class GenerateClientMessages : DefaultTask() {
    @get:InputFile
    @get:PathSensitive(PathSensitivity.NONE)
    abstract val catalog: RegularFileProperty

    @get:OutputDirectory
    abstract val sources: DirectoryProperty

    @TaskAction
    fun generate() {
        val file = sources.file("io/github/mr3zee/artlibrary/client/ClientMessages.kt").get().asFile
        file.parentFile.mkdirs()
        file.writeText(clientMessagesOf(catalog.get().asFile.readText()))
    }
}

/** @param catalog the text of `shared/messages/en-US.json` */
fun clientMessagesOf(catalog: String): String {
    val texts = (JsonSlurper().parseText(catalog) as Map<*, *>).entries
        .map { (name, text) -> name as String to text as String }
        .filter { (name) -> name.startsWith(PREFIX) }
    val functions = texts.map { (name, text) -> functionNameOf(name) to functionOf(name, text) }
    functions.groupBy({ it.first }, { it.second }).forEach { (name, same) ->
        check(same.size == 1) { "Two messages of the catalog make the function \"$name\"." }
    }
    return buildString {
        appendLine("package io.github.mr3zee.artlibrary.client")
        appendLine()
        appendLine("/** The messages of the view models. The build makes this file from `shared/messages`. */")
        appendLine("internal object ClientMessages {")
        append(functions.joinToString("\n") { it.second })
        appendLine("}")
    }
}

private const val PREFIX = "client."

private fun functionNameOf(name: String): String =
    name.removePrefix(PREFIX).split('.', '-').joinToString("") { it.replaceFirstChar(Char::uppercase) }.replaceFirstChar(Char::lowercase)

private fun functionOf(name: String, text: String): String {
    val parameters = parametersOf(name, text)
    val declared = parameters.entries.joinToString { (parameter, type) -> "$parameter: $type" }
    val values = parameters.keys.joinToString("") { ", \"$it\" to $it" }
    val comment = text.replace("*/", "*&#47;").replace(Regex("\\s+"), " ")
    return "    /** $comment */\n    fun ${functionNameOf(name)}($declared) = Message(\"$name\"$values)\n"
}

/** The parameters of a message with their Kotlin types. The build of the web app checks the rest of the syntax. */
private fun parametersOf(name: String, text: String): Map<String, String> {
    val pattern = try {
        MessagePattern(text)
    } catch (e: IllegalArgumentException) {
        throw IllegalStateException("The syntax of the message \"$name\" is wrong: ${e.message}", e)
    }
    val types = linkedMapOf<String, String>()
    for (index in 0 until pattern.countParts()) {
        val part = pattern.getPart(index)
        if (part.type != Part.Type.ARG_START) continue
        val type = when (part.argType) {
            ArgType.NONE -> "String"
            ArgType.PLURAL -> "Int"
            ArgType.SIMPLE -> if (pattern.getSubstring(pattern.getPart(index + 2)) == "number") "Int" else null
            else -> null
        }
        val parameter = pattern.getSubstring(pattern.getPart(index + 1))
        checkNotNull(type) { "The message \"$name\" is for a view model, so {$parameter} can be a text, a number, or a plural." }
        val before = types.put(parameter, type)
        check(before == null || before == type) { "{$parameter} of the message \"$name\" has two types." }
    }
    return types
}
