import org.gradle.process.ExecOperations
import java.io.ByteArrayOutputStream
import javax.inject.Inject

// For the modules with tests that start containers. Without space on the disk of Docker, a test task fails before its first test and names
// the cause. The data of Postgres is in memory, so the tests need the space only for an image and for one test with a restart.
interface Commands {
    @get:Inject
    val operations: ExecOperations
}

tasks.withType<Test>().configureEach {
    val operations = objects.newInstance<Commands>().operations
    val script = rootProject.layout.projectDirectory.file("tools/docker-space.sh").asFile.path
    doFirst {
        val output = ByteArrayOutputStream()
        val result = operations.exec {
            commandLine(script, "--check", "--min", "2")
            standardOutput = output
            errorOutput = output
            isIgnoreExitValue = true
        }
        if (result.exitValue != 0) throw GradleException(output.toString().trim())
    }
}

// Docker for macOS listens on all addresses with a port that a server of a test can have on 127.0.0.1 already. Then that server gets the
// connections for the container. The tests listen only on the IPv4 address, so the IPv6 address always leads to the container.
if (System.getProperty("os.name").startsWith("Mac")) {
    tasks.withType<Test>().configureEach { environment("TESTCONTAINERS_HOST_OVERRIDE", "::1") }
}

// Each test class runs in one of these JVMs, and each JVM has its own Postgres container. A class uses about one processor and two services,
// so a quarter of the processors keeps the machine usable. The tests that measure time run one after the other.
val forks = providers.gradleProperty("testForks").map(String::toInt)
    .orElse(maxOf(1, Runtime.getRuntime().availableProcessors() / 4))
tasks.withType<Test>().matching { it.name != "timingTest" }.configureEach {
    maxParallelForks = forks.get()
}
