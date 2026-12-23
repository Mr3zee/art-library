import org.gradle.api.tasks.Input
import org.gradle.api.tasks.Internal
import org.gradle.api.tasks.testing.Test
import org.gradle.process.CommandLineArgumentProvider
import java.io.File

/**
 * Gives the path of a file or a directory to the tests as a system property. The path isn't an input of the task, so
 * another worktree gets the test results from the build cache. Declare the content with `inputs.file` or `inputs.dir`.
 */
fun Test.pathProperty(name: String, path: File) {
    jvmArgumentProviders.add(PathProperty(name, path))
}

private class PathProperty(@get:Input val name: String, @get:Internal val path: File) : CommandLineArgumentProvider {
    override fun asArguments() = listOf("-D$name=$path")
}
