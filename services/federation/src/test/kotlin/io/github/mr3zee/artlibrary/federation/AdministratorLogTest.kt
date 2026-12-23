package io.github.mr3zee.artlibrary.federation

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import io.github.mr3zee.artlibrary.friends.v1.FederationMode
import io.github.mr3zee.artlibrary.friends.v1.FinishKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.SetFederationModeRequest
import io.github.mr3zee.artlibrary.friends.v1.StartKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import kotlin.test.Test
import kotlin.test.assertEquals
import org.slf4j.LoggerFactory

/** Each change of the mode or of the key by the administrator has a line in the log. It has no account. */
class AdministratorLogTest {
    private suspend fun logged(block: suspend () -> Unit): List<String> {
        val logger = LoggerFactory.getLogger("io.github.mr3zee.artlibrary.federation.instance") as Logger
        val appender = ListAppender<ILoggingEvent>().apply { start() }
        logger.addAppender(appender)
        try {
            block()
        } finally {
            logger.detachAppender(appender)
        }
        return appender.list.filter { it.level.isGreaterOrEqual(Level.INFO) }.map { it.formattedMessage }
    }

    @Test
    fun logsChangesOfTheModeAndTheKey() = federationTest(domain = "a.example") {
        val old = contact.keys.current
        // A static document, so the rotation waits.
        network.documents["a.example"] = loaded(documentOf("a.example", old))
        lateinit var next: String
        val lines = logged {
            settings.setFederationMode(SetFederationModeRequest { mode = FederationMode.ALLOWLIST })
            next = settings.startKeyRotation(StartKeyRotationRequest {}).settings.key.nextKeyId
            // It only checks the document, so it has no line.
            settings.startKeyRotation(StartKeyRotationRequest {})
            settings.finishKeyRotation(FinishKeyRotationRequest { keyId = next })
        }
        assertEquals(
            listOf(
                "The administrator set the federation mode of this instance to ALLOWLIST.",
                "The administrator started a rotation of the instance key. The new key is $next.",
                "The administrator finished the rotation to the key $next without a check of the published document.",
                "The instance has the new key $next. Save the key file again.",
            ),
            lines,
        )
    }
}
