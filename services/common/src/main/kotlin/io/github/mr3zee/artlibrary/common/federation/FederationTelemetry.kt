package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.withoutPropagation
import io.grpc.Attributes
import io.grpc.CallOptions
import io.grpc.Channel
import io.grpc.ClientCall
import io.grpc.ClientInterceptor
import io.grpc.ForwardingClientCall.SimpleForwardingClientCall
import io.grpc.ForwardingServerCall.SimpleForwardingServerCall
import io.grpc.ForwardingServerCallListener.SimpleForwardingServerCallListener
import io.grpc.Metadata
import io.grpc.MethodDescriptor
import io.grpc.ServerCall
import io.grpc.ServerCallHandler
import io.grpc.ServerInterceptor
import io.grpc.Status
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.common.Attributes as Labels
import io.opentelemetry.api.metrics.DoubleHistogram
import io.opentelemetry.api.metrics.LongCounter
import io.opentelemetry.instrumentation.grpc.v1_6.GrpcTelemetry
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.time.Duration
import kotlin.time.DurationUnit
import kotlin.time.TimeSource

/**
 * The telemetry of the server. Its metrics have the header `:authority` as a label. A stranger selects this header and
 * could make a new series with each call, so the telemetry doesn't get it.
 */
internal fun federationServerTelemetry(telemetry: OpenTelemetry): ServerInterceptor {
    val interceptor = GrpcTelemetry.create(telemetry.withoutPropagation()).createServerInterceptor()
    return object : ServerInterceptor {
        override fun <Request, Response> interceptCall(
            call: ServerCall<Request, Response>,
            headers: Metadata,
            next: ServerCallHandler<Request, Response>,
        ): ServerCall.Listener<Request> = interceptor.interceptCall(
            object : SimpleForwardingServerCall<Request, Response>(call) {
                override fun getAuthority(): String? = null
            },
            headers, next,
        )
    }
}

/** The telemetry of the client. It doesn't get the host and the address, because they show whom the users visit. */
internal fun federationClientTelemetry(telemetry: OpenTelemetry): ClientInterceptor {
    val interceptor = GrpcTelemetry.create(telemetry.withoutPropagation()).createClientInterceptor()
    return object : ClientInterceptor {
        override fun <Request, Response> interceptCall(
            method: MethodDescriptor<Request, Response>,
            options: CallOptions,
            next: Channel,
        ): ClientCall<Request, Response> = interceptor.interceptCall(method, options, WithoutHost(next))
    }
}

private class WithoutHost(private val channel: Channel) : Channel() {
    override fun authority() = "federation"

    override fun <Request, Response> newCall(
        method: MethodDescriptor<Request, Response>,
        options: CallOptions,
    ): ClientCall<Request, Response> =
        object : SimpleForwardingClientCall<Request, Response>(channel.newCall(method, options)) {
            override fun getAttributes(): Attributes = Attributes.EMPTY
        }
}

/** The scope of the metrics of `federation`. */
const val FEDERATION_METER = "io.github.mr3zee.artlibrary.federation"

/** The side that starts a call between two instances. */
enum class CallDirection { IN, OUT }

/**
 * The metric for the calls between instances. A label has only names of the contract, so no label shows the other instance. The number of
 * the calls of `SharedLibraryService` can still show visits, see "Logs and metrics" in `docs/federation.md`.
 */
class CallMetric(telemetry: OpenTelemetry) {
    private val calls: DoubleHistogram = telemetry.getMeter(FEDERATION_METER)
        .histogramBuilder("artlibrary.federation.calls").setUnit("s").setDescription("Calls between this instance and other ones")
        .setExplicitBucketBoundariesAdvice(listOf(0.05, 0.25, 1.0, 2.5, 10.0, 30.0))
        .build()

    /**
     * @param method the name in the contract, without the service
     * @param status the name of the gRPC status
     */
    fun record(direction: CallDirection, method: String, status: String, reason: FederationReason?, time: Duration) {
        val labels = Labels.builder().put("direction", direction.name).put("method", method).put("status", status)
        reason?.let { labels.put("reason", it.name) }
        calls.record(time.toDouble(DurationUnit.SECONDS), labels.build())
    }
}

/** Counts each call of the contract that arrives, also one that a check rejects. */
internal class IncomingCallMetric(telemetry: OpenTelemetry) : ServerInterceptor {
    private val metric = CallMetric(telemetry)

    override fun <Request, Response> interceptCall(
        call: ServerCall<Request, Response>,
        headers: Metadata,
        next: ServerCallHandler<Request, Response>,
    ): ServerCall.Listener<Request> {
        val start = TimeSource.Monotonic.markNow()
        val isCounted = AtomicBoolean()
        fun count(status: Status.Code, reason: FederationReason?) {
            if (isCounted.compareAndSet(false, true)) {
                metric.record(CallDirection.IN, checkNotNull(call.methodDescriptor.bareMethodName), status.name, reason, start.elapsedNow())
            }
        }
        val listener = next.startCall(
            object : SimpleForwardingServerCall<Request, Response>(call) {
                override fun close(status: Status, trailers: Metadata) {
                    val name = trailers.get(FederationMetadata.REASON)
                    count(status.code, FederationReason.entries.find { it.name == name })
                    super.close(status, trailers)
                }
            },
            headers,
        )
        return object : SimpleForwardingServerCallListener<Request>(listener) {
            /** The other side ended the call before its answer. */
            override fun onCancel() {
                count(Status.Code.CANCELLED, null)
                super.onCancel()
            }
        }
    }
}

/** The limits that a call of another instance can reach. */
internal enum class ReachedLimit { SOURCE, NETWORK, TOTAL, DOMAIN, CAPACITY }

internal class LimitMetric(telemetry: OpenTelemetry) {
    private val limited: LongCounter = telemetry.getMeter(FEDERATION_METER)
        .counterBuilder("artlibrary.federation.limited").setDescription("Calls of other instances that reached a limit").build()

    fun count(limit: ReachedLimit) = limited.add(1, Labels.of(LIMIT, limit.name))

    private companion object {
        val LIMIT: AttributeKey<String> = AttributeKey.stringKey("limit")
    }
}

/** Why this instance loads a document of another one. */
internal enum class LoadCause {
    /** An own message, a friendship, the daily load, or the recheck of a key. */
    OWN,

    /** A request with a signature that isn't valid. */
    SIGNATURE,
}

internal enum class LoadResult { SUCCESS, ERROR, LIMITED }

internal class LoadMetric(telemetry: OpenTelemetry) {
    private val loads: LongCounter = telemetry.getMeter(FEDERATION_METER)
        .counterBuilder("artlibrary.federation.document.loads").setDescription("Loads of the documents of other instances").build()

    /** @param load `null` when a limit stopped the load */
    fun count(cause: LoadCause, load: DocumentLoad?) {
        val result = when (load) {
            null -> LoadResult.LIMITED
            is DocumentLoad.Loaded -> LoadResult.SUCCESS
            is DocumentLoad.Failed -> LoadResult.ERROR
        }
        loads.add(1, Labels.of(CAUSE, cause.name, RESULT, result.name))
    }

    private companion object {
        val CAUSE: AttributeKey<String> = AttributeKey.stringKey("cause")
        val RESULT: AttributeKey<String> = AttributeKey.stringKey("result")
    }
}
