package io.github.mr3zee.artlibrary.common

/** Reads configuration values. An empty value counts as absent. */
class Environment(private val variables: Map<String, String> = System.getenv()) {
    fun optional(name: String): String? = variables[name]?.ifBlank { null }

    fun string(name: String, default: String): String = optional(name) ?: default

    fun required(name: String): String = optional(name)
        ?: throw StartupException("The environment variable $name isn't set.")

    fun port(name: String, default: Int): Int {
        val text = string(name, default.toString())
        return text.toIntOrNull()?.takeIf { it in 0..65535 }
            ?: throw StartupException("$name must be a port number from 0 to 65535, but it is \"$text\".")
    }
}
