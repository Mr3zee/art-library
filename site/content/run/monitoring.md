---
title: Logs and monitoring
description: After this page, you can see how your instance is doing.
---

Nothing leaves the instance by default: no statistics, no error reports.

## Is it alive?

```sh
docker compose ps
curl http://localhost:8480/api/v1/ready
```

`{"status":"ready"}` means that the web app, the library, and the catalog work. The service for friends isn't a part of this answer, because the rest works without it.

## Logs

```sh
docker compose logs --tail 100 library
```

Without the name of a service, the command shows all of them. Docker keeps at most 30 MB for each container.

- The logs have no titles, no user names, and no texts of your readers. With `LOG_LEVEL=DEBUG`, they do. So use `DEBUG` only for a short time.
- The reverse proxy writes no access log. It would show who visits whom, and when.

## Measurements with Prometheus

`metrics.yaml` starts Prometheus on the same computer. Add it to the files in `deploy/.env`, and start the instance again:

```ini
COMPOSE_FILE=compose.yaml:metrics.yaml
```

With a reverse proxy, `COMPOSE_FILE` has more files already. Then put `:metrics.yaml` at the end of the line.

Open `http://localhost:9090` on the computer of the instance. The first numbers arrive after about a minute. Some useful queries:

| Question | Query |
|---|---|
| How many requests did the web app make, for each path? | `sum by (http_route) (http_server_request_duration_seconds_count)` |
| Do messages wait for another instance? In seconds. | `artlibrary_federation_outbox_age_seconds` |
| Which friendships pause, and why? | `artlibrary_federation_paused` |
| Does somebody send forged calls? | `sum by (step) (increase(artlibrary_federation_rejected_requests_total[1h]))` |

The last three have an answer only on an instance with a domain. The last one stays empty until a call is refused.

Prometheus has no password, so its port stays on this computer.

> [!NOTE]
> In an instance with one reader, the number of calls shows the visits of friends. The room never shows visits, so don't use the numbers to look for them.

## Your own collector

The services speak OpenTelemetry. Set the address of your collector:

```ini
OTEL_EXPORTER_OTLP_ENDPOINT=http://collector.example:4318
```

The services then send metrics, traces, and logs to it, and to nobody else. They remove titles, names, and addresses first.

To look at everything one time, the profile `observability` starts Grafana with its databases on this computer. It is made for development. It stores its data only until the container is removed:

```sh
OTEL_EXPORTER_OTLP_ENDPOINT=http://observability:4318 \
  docker compose --profile observability up --detach
```

Then open `http://localhost:3000`.
