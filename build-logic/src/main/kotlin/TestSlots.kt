import org.gradle.api.GradleException
import org.gradle.api.file.RegularFileProperty
import org.gradle.api.logging.Logger
import org.gradle.api.services.BuildService
import org.gradle.api.services.BuildServiceParameters
import org.gradle.tooling.events.FinishEvent
import org.gradle.tooling.events.OperationCompletionListener
import org.gradle.tooling.events.task.TaskFinishEvent
import java.util.concurrent.ConcurrentHashMap

/**
 * Takes the slots of a test task from the budget of test workers of this machine, see `tools/slots.sh`. A task without work, for example with
 * a result from the build cache, takes none.
 *
 * A process holds the slots of each task until its input closes. The input also closes when the Gradle daemon dies.
 */
abstract class TestSlots : BuildService<TestSlots.Parameters>, OperationCompletionListener, AutoCloseable {
    interface Parameters : BuildServiceParameters {
        val script: RegularFileProperty
    }

    private val holders = ConcurrentHashMap<String, Process>()

    /** Waits for up to [want] slots for the task [path] and returns their number. */
    fun acquire(path: String, want: Int, logger: Logger): Int {
        val script = parameters.script.get().asFile.path
        val builder = ProcessBuilder(script, "hold", "--slots", want.toString(), "--name", path).redirectErrorStream(true)
        // The daemon gets the variables of each build. A build always uses the slots of the machine.
        builder.environment().keys.removeAll(TOOL_TEST_VARIABLES)
        val process = builder.start()
        holders[path] = process
        var last = ""
        // Not `useLines`: it closes the stream of a process that still runs.
        val output = process.inputStream.bufferedReader()
        while (true) {
            val line = output.readLine() ?: break
            if (line.startsWith(GRANTED)) return line.removePrefix(GRANTED).toInt()
            logger.lifecycle("$path: $line")
            last = line
        }
        holders.remove(path)
        val code = process.waitFor()
        if (code in NO_NODE) {
            logger.lifecycle("$path runs without test slots, because Node.js 26 is missing.")
            return minOf(want, FORKS_WITHOUT_SLOTS)
        }
        throw GradleException("$path has no test slots: $last")
    }

    override fun onFinish(event: FinishEvent) {
        if (event is TaskFinishEvent) release(event.descriptor.taskPath)
    }

    override fun close() = holders.keys.toList().forEach(::release)

    private fun release(path: String) {
        val process = holders.remove(path) ?: return
        process.outputStream.close()
        process.waitFor()
    }

    private companion object {
        const val GRANTED = "GRANTED "

        /** Only the tests of the tools in `web/` set these. */
        val TOOL_TEST_VARIABLES = setOf("TEST_SLOTS_DIR", "TEST_SLOTS_PRIVATE_ONLY", "TEST_SLOTS_POLL_MS", "TEST_SLOTS_LINE_MS")

        /** The shell doesn't find `node`, or `tools/slots.mjs` needs a newer one. */
        val NO_NODE = setOf(127, 69)
        const val FORKS_WITHOUT_SLOTS = 2
    }
}
