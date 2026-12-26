package io.github.mr3zee.artlibrary.allinone

import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.util.concurrent.TimeUnit.SECONDS
import kotlin.test.Test
import kotlin.test.assertEquals

/**
 * `deploy/smoke-test.sh` writes requests to the public API by hand. The CI runs it with the images, and this test finds an old
 * path or an old field in it before a push.
 */
class SmokeScriptTest {
    @Test
    fun smokeTestFitsTheApi(@TempDir directory: File) {
        val web = directory.resolve("web").apply { resolve("assets").mkdirs() }
        // The script loads each file that the page names. The real page comes from the build of the web app.
        web.resolve("index.html").writeText("""<script src="/assets/a.js"></script><script src="/assets/b.js"></script>""")
        for (name in listOf("a", "b")) web.resolve("assets/$name.js").writeText("")
        val output = directory.resolve("output.txt")

        RealStack(webDir = web).use { stack ->
            val script = ProcessBuilder("sh", "../../deploy/smoke-test.sh", stack.url)
                .redirectErrorStream(true).redirectOutput(output).start()
            try {
                val hasEnded = script.waitFor(60, SECONDS)
                assertEquals(0, if (hasEnded) script.exitValue() else null, output.readText())
            } finally {
                script.destroyForcibly()
            }
        }
    }
}
