# syntax=docker/dockerfile:1

# One image per service. Select it with --target: catalog, library, federation, gateway, or all-in-one.
# The services listen on 127.0.0.1 by default, so each image sets the address for its public ports.

FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
# Without `web`, so that a change of the web app doesn't build the services again.
COPY gradlew gradle.properties settings.gradle.kts build.gradle.kts ./
COPY gradle gradle
COPY build-settings build-settings
COPY build-logic build-logic
COPY shared shared
COPY proto proto
COPY services services
# `deploy/gradle-deps` is empty, except in CI, which puts the Gradle dependency cache there (`modules-2`). Gradle reads
# it as a read-only cache and downloads only what isn't there.
# `locked`: a second build on this computer waits. Two Gradle processes in different containers can't share the lock of the cache, and one fails.
RUN --mount=type=cache,target=/root/.gradle,sharing=locked \
    --mount=type=bind,source=deploy/gradle-deps,target=/gradle-deps \
    if [ -d /gradle-deps/modules-2 ]; then export GRADLE_RO_DEP_CACHE=/gradle-deps; fi && \
    ./gradlew --no-daemon --console=plain \
      :services:catalog:installDist \
      :services:library:installDist \
      :services:federation:installDist \
      :services:gateway:installDist \
      :services:all-in-one:installDist

# The Kotlin code of the web app, as an npm package.
FROM build AS client
COPY kotlin-js-store kotlin-js-store
RUN --mount=type=cache,target=/root/.gradle,sharing=locked \
    --mount=type=bind,source=deploy/gradle-deps,target=/gradle-deps \
    if [ -d /gradle-deps/modules-2 ]; then export GRADLE_RO_DEP_CACHE=/gradle-deps; fi && \
    ./gradlew --no-daemon --console=plain :shared:client:jsBrowserProductionLibraryDistribution

FROM node:26-slim AS web
WORKDIR /src/web
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml ./
RUN npm install --global "$(node --print 'require("./package.json").packageManager')"
COPY --from=client /src/shared/client/build/dist/js/productionLibrary ../shared/client/build/dist/js/productionLibrary
RUN --mount=type=cache,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store
COPY web .
RUN pnpm build

FROM eclipse-temurin:21-jre AS runtime
RUN useradd --system --no-create-home app \
    # A new volume on one of these directories gets its owner.
    && install --directory --owner=app /data/covers \
    && install --directory --owner=app --mode=0700 /data/federation
USER app
# The rest of the memory of the container is for the classes, the threads, and the network buffers.
# After a lack of memory, a new process is better than one with missing threads. The Compose file starts it again.
ENV JAVA_OPTS="-XX:MaxRAMPercentage=60 -XX:+ExitOnOutOfMemoryError"

# The health checks of catalog, library, and federation call the gRPC health service with this tool.
FROM runtime AS grpc-runtime
COPY --from=ghcr.io/grpc-ecosystem/grpc-health-probe:v0.4.65 /ko-app/grpc-health-probe /usr/local/bin/

FROM grpc-runtime AS catalog
ENV CATALOG_GRPC_HOST=0.0.0.0
ENV CATALOG_COVER_DIR=/data/covers
COPY --from=build /src/services/catalog/build/install/catalog /app
EXPOSE 8481
ENTRYPOINT ["/app/bin/catalog"]

FROM grpc-runtime AS library
ENV LIBRARY_GRPC_HOST=0.0.0.0
COPY --from=build /src/services/library/build/install/library /app
EXPOSE 8482
ENTRYPOINT ["/app/bin/library"]

FROM grpc-runtime AS federation
ENV FEDERATION_GRPC_HOST=0.0.0.0
ENV FEDERATION_EXTERNAL_HOST=0.0.0.0
ENV FEDERATION_KEY_FILE=/data/federation/instance.key
COPY --from=build /src/services/federation/build/install/federation /app
EXPOSE 8483 8484
ENTRYPOINT ["/app/bin/federation"]

FROM runtime AS gateway
ENV GATEWAY_HTTP_HOST=0.0.0.0
ENV GATEWAY_WEB_DIR=/web
COPY --from=build /src/services/gateway/build/install/gateway /app
COPY --from=web /src/web/dist /web
EXPOSE 8480
ENTRYPOINT ["/app/bin/gateway"]

FROM runtime AS all-in-one
ENV GATEWAY_HTTP_HOST=0.0.0.0
ENV CATALOG_COVER_DIR=/data/covers
ENV FEDERATION_EXTERNAL_HOST=0.0.0.0
ENV FEDERATION_KEY_FILE=/data/federation/instance.key
ENV GATEWAY_WEB_DIR=/web
COPY --from=build /src/services/all-in-one/build/install/all-in-one /app
COPY --from=web /src/web/dist /web
EXPOSE 8480 8484
ENTRYPOINT ["/app/bin/all-in-one"]
