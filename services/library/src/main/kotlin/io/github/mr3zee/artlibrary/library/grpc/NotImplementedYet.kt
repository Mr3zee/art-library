package io.github.mr3zee.artlibrary.library.grpc

import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

/** The end of each call that exists only in the contract. F3 replaces all uses and deletes this file. */
internal fun notImplementedYet(call: String): Nothing =
    throw GrpcStatusCode.UNIMPLEMENTED.asException("$call isn't implemented yet.")
