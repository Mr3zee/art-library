import org.gradle.api.artifacts.component.ModuleComponentIdentifier
import org.gradle.api.tasks.testing.AbstractTestTask
import org.gradle.build.event.BuildEventsListenerRegistry
import javax.inject.Inject

plugins {
    base
}

group = "io.github.mr3zee.artlibrary"
version = "0.1.0-SNAPSHOT"

// The archive names of `:services:library` and a future `:shared:library` must not collide in one lib directory.
extensions.configure<BasePluginExtension> {
    archivesName = "art-library" + path.replace(':', '-')
}

tasks.withType<AbstractArchiveTask>().configureEach {
    isPreserveFileTimestamps = false
    isReproducibleFileOrder = true
}

tasks.withType<Test>().configureEach {
    useJUnitPlatform()
    // The label of the containers that the tests start. `tools/docker-space.sh` reads it.
    pathProperty("docker.run", File(rootDir.name + path))
}

interface BuildEvents {
    @get:Inject
    val registry: BuildEventsListenerRegistry
}

// Each test task waits here for its slots, also the ones on Node.js. So a plain `./gradlew test` shares the machine with the runs of all
// other worktrees.
val testSlots = gradle.sharedServices.registerIfAbsent("testSlots", TestSlots::class) {
    parameters.script = rootProject.layout.projectDirectory.file("tools/slots.sh")
}
objects.newInstance<BuildEvents>().registry.onTaskCompletion(testSlots)
tasks.withType<AbstractTestTask>().configureEach {
    val slots = testSlots
    usesService(slots)
    doFirst {
        if (this is Test) maxParallelForks = slots.get().acquire(path, maxParallelForks, logger)
        else slots.get().acquire(path, 1, logger)
    }
}

// CI runs this task in one job before all others, so that only that job downloads from the repositories. Compilation
// alone doesn't download the runtime dependencies. A failed download fails the task.
tasks.register("resolveDependencies") {
    description = "Downloads the external dependencies of all configurations of this project."
    val external = objects.fileCollection()
    configurations.filter { it.isCanBeResolved }.forEach { configuration ->
        external.from(
            configuration.incoming.artifactView {
                componentFilter { it is ModuleComponentIdentifier }
            }.files,
        )
    }
    doLast { external.files }
}
