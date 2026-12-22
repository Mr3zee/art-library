# syntax=docker/dockerfile:1

# One image per service. Select it with --target: catalog, library, gateway, or all-in-one.
# The services listen on 127.0.0.1 by default, so each image sets the address for its public ports.

FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
COPY . .
RUN --mount=type=cache,target=/root/.gradle \
    ./gradlew --no-daemon --console=plain \
      :services:catalog:installDist \
      :services:library:installDist \
      :services:gateway:installDist \
      :services:all-in-one:installDist

FROM eclipse-temurin:21-jre AS runtime
RUN useradd --system --no-create-home app \
    # A new volume on this directory gets its owner.
    && install --directory --owner=app /data/covers
USER app
ENV JAVA_OPTS="-XX:MaxRAMPercentage=75"

# The health checks of catalog and library call the gRPC health service with this tool.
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

FROM runtime AS gateway
ENV GATEWAY_HTTP_HOST=0.0.0.0
COPY --from=build /src/services/gateway/build/install/gateway /app
EXPOSE 8480
ENTRYPOINT ["/app/bin/gateway"]

FROM runtime AS all-in-one
ENV GATEWAY_HTTP_HOST=0.0.0.0
ENV CATALOG_COVER_DIR=/data/covers
COPY --from=build /src/services/all-in-one/build/install/all-in-one /app
EXPOSE 8480
ENTRYPOINT ["/app/bin/all-in-one"]
