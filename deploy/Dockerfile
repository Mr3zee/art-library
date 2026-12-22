# syntax=docker/dockerfile:1

# One image per service. Select it with --target: catalog, library, gateway, or all-in-one.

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
RUN useradd --system --no-create-home app
USER app
ENV JAVA_OPTS="-XX:MaxRAMPercentage=75"

FROM runtime AS catalog
COPY --from=build /src/services/catalog/build/install/catalog /app
EXPOSE 8481
ENTRYPOINT ["/app/bin/catalog"]

FROM runtime AS library
COPY --from=build /src/services/library/build/install/library /app
EXPOSE 8482
ENTRYPOINT ["/app/bin/library"]

FROM runtime AS gateway
COPY --from=build /src/services/gateway/build/install/gateway /app
EXPOSE 8480
ENTRYPOINT ["/app/bin/gateway"]

FROM runtime AS all-in-one
COPY --from=build /src/services/all-in-one/build/install/all-in-one /app
EXPOSE 8480
ENTRYPOINT ["/app/bin/all-in-one"]
