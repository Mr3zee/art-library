package io.github.mr3zee.artlibrary.api

import kotlinx.serialization.Serializable

/** The response of `GET /api/v1/health` and `GET /api/v1/ready`. */
@Serializable
data class HealthResponse(val status: String)
