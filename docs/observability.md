# Observability and administration

This document is the plan for telemetry, dashboards, alerts, and the administrator view. It covers the
[hosted instance](cloud.md) and self-hosted instances.

- [What exists](#what-exists), [What leaves a service](#what-leaves-a-service), and [Logs](#logs) describe the code. All other sections are
  a plan.
- The decisions for the stakeholder are in [Questions for the hosted instance](cloud-questions.md).
- The IDs in parentheses point to the [decision log](DECISIONS.md) and to [Technical debt](tech-debt.md).

## Summary

| | Self-hosted | Hosted |
|---|---|---|
| Default | No telemetry leaves the services. Logs on the console, and a status page in the settings drawer. | Metrics, logs, and traces through an OpenTelemetry Collector on the server |
| Storage | None | The free plan of Grafana Cloud in Germany (Q6) |
| Optional | A Compose profile with Grafana, Prometheus, Loki, and Tempo in one container, or any other OpenTelemetry endpoint | A second server with the same tools, when the free plan or its privacy doesn't fit |
| Alerts | A warning in the settings drawer | E-mail, and a push message for urgent ones |

Rules for both:

- Telemetry never shows who visits whom, who is a friend of whom, or what a user has.
- A service sends telemetry only to the address that the administrator sets. The project gets no data from any instance.

## What exists

Checked in the code of this branch on 2026-12-23.

| Part | State |
|---|---|
| OpenTelemetry SDK | `startTelemetry` in `services/common`. The export is off until `OTEL_EXPORTER_OTLP_ENDPOINT` has a value. All `OTEL_*` variables work. |
| Traces | HTTP server, gRPC client and server, HTTP client of the catalog. No spans for the database. |
| Metrics | The duration of HTTP requests, gRPC calls, and requests to the sources, from the libraries. The own metrics of `federation`, see [Own metrics](#own-metrics). |
| Redaction | Lists of the attributes that can leave a service, for traces, metrics, and logs. See [What leaves a service](#what-leaves-a-service). |
| Logs | Text or JSON on the console with the trace ID, level `INFO`. The same events go to the export. See [Logs](#logs). |
| Health | `/api/v1/health` and `/api/v1/ready` in the gateway, and the gRPC health service in the others |
| Privacy | A trace starts in the gateway and ends in the own services: the gateway ignores the trace headers of a browser, and the book sources and other instances get none. The federation transport hides the host of a friend (T-089). `TelemetryPrivacyTest` in `services/all-in-one` sends marked values through all services. `library`, `catalog`, and the gateway have their own tests. |
| Limits for logs | At most 10 equal warnings or errors in 1 minute. `LimitedLog` has the same limit for forged requests. The Compose file limits the files. |
| Limits for memory | Each container in the Compose file has one |
| Compose profile `observability` | `grafana/otel-lgtm` for the development, without a volume and without dashboards |

### What is missing

| Gap | Effect | Package |
|---|---|---|
| No metrics for the JVM, the connection pool, limits, queues, or the sources | An alert can't name the cause | O2 |
| No version in the telemetry and in the API | Nobody sees which release runs | O2 |
| No check for the port 8484 | The gateway can be ready while other instances get errors | O2 |
| `federation` isn't part of `/ready`, by design | An alert needs its own check | O2 |
| No dashboard, no alert, no runbook | | O5, OC2 to OC4 |
| The administrator routes exist only in the contract | | F11, O4 |

## Privacy rules for signals

### Forbidden labels

A label multiplies the number of time series, and everybody with access to the metrics can read it. These values are never a
label of a metric, and never a field of a trace. The last column names the exceptions for logs. With `LOG_LEVEL=DEBUG`, the
console shows all values, but the export doesn't.

| Value | Reason | In a log line |
|---|---|---|
| Account ID, user name, display name, role with a time | It identifies a user. | No |
| Friendship ID, letter ID, pair of accounts | It shows who knows whom (P-052). | No |
| Domain, host, `:authority`, or IP address of another instance | It shows contacts, and a stranger can create any number of them. A time with a domain shows a visit (P-049). | The domain, only for an error, a friendship message, or a rejected signature, as in [Logs and metrics](federation.md#logs-and-metrics) |
| Key ID of another instance | It is the same as the domain. | No |
| Item, edition, read, or shelf ID, cover key | It shows what a user has. | No |
| ISBN, title, author, search text | The same | No |
| Version of a room | All visitors get the same value, so it shows whose room it is. | No |
| Address of a browser, user agent | It identifies a person. | No |
| Session token, invite code, password, nonce, signature, API key, cookie | It is a secret. | No |
| Trace ID | It has no limit for the number of values. | Yes |
| Complete URL or path | It has IDs. Use the route template. | No |
| Message of an exception | It can have each of these values. | Only of the types in [What leaves a service](#what-leaves-a-service) |

### What a number still shows

- On an instance with one user, the number of calls to `ReadSharedLibrary` shows the visits of friends.
  [Federation](federation.md#logs-and-metrics) names this. So a self-hoster who turns the profile on reads a sentence
  about it first.
- The hosted instance shows the calls of federation only as totals for all accounts and all instances.
- The count of friendships by state is a total. The dashboard hides it while the instance has less than 10 accounts.
- No metric counts the visits, the friends, or the books of one account. No panel has a "top users" list.

## What leaves a service

`TelemetryRedaction.kt` in `services/common` has a list for each signal. A value that isn't in a list stays in the process, so a
new version of a library can't add one. All exporters get the data after this step.

| Signal | What stays |
|---|---|
| Span of the HTTP server and of the HTTP client | `http.request.method`, `http.route`, `http.response.status_code`, `error.type`, `source` |
| Span of a gRPC server or client | `rpc.system`, `rpc.service`, `rpc.method`, `rpc.grpc.status_code`, `error.type`, and the stable names `rpc.system.name` and `rpc.response.status_code` |
| Span of another library | No attribute. The name is the name of the library. |
| Name of a span | The method and the route template, or the service and the method. The service makes it from the attributes above. |
| Event of a span | Only `exception`, with `exception.type` |
| Status of a span | The code without the description |
| Label of a metric | The attributes of HTTP and gRPC above, `step`, `direction`, `method`, `status`, `reason`, `limit`, `cause`, `result`, and `state` |
| Example of a metric (exemplar) | None. It has all attributes, also those that aren't labels. |
| Log record | The message, the level, `logger`, `exception.type`, and `exception.stacktrace` |
| Log record of another source | `exception.type`, no text |
| Resource | `service.name`, `service.version`, `service.instance.id`, `deployment.environment.name`, `telemetry.sdk.*` |

- `source` is `open_library`, `google_books`, `covers`, or `other`.
- The label `source` is a source of books. Never use it for the source address of a request.
- A new label of a metric needs an entry in the list. Without it, the label disappears without an error.
- The services have no spans for the database. A span of a database library has no statement, because its library isn't in the
  list.
- The gateway ignores `traceparent`, `tracestate`, and `baggage` of a browser, so each request has its own trace ID. The catalog sends
  none of them to the book sources. `withoutPropagation()` does both.
- The state of a trace (`tracestate`) isn't exported.

Text in the log:

| Text | Rule |
|---|---|
| Message of an own logger | Stays, without UUIDs, cover keys, ISBNs, tokens in base64url, and e-mail addresses. The code puts no personal data into it. `LogStatementsTest` has the list of the arguments that a statement can have. |
| Message of Flyway, HikariCP, and OpenTelemetry | The same |
| Message of another library | A fixed text. Exposed, for example, logs the statement with its values. |
| Request in the gateway | The method and the route template, for example `GET /api/v1/(session)/covers/{key}` |
| Exception | The class of it and of its causes. The message only for a class with `SafeMessage`, a timeout, a lack of memory, and the connection pool. |
| Exception of gRPC | The class and the status |
| Exception of the database | The class, the SQL state, and the name of the constraint. The message only for a problem with the connection, the sign-in, or the resources of the server. |
| URL of a database | The hosts and the name of the database, without the user and the parameters, because they can have a password |
| Uncaught exception, `java.util.logging` | The same way as all other events |

## Signals

### Resource fields

| Field | Example |
|---|---|
| `service.name` | `library`. The all-in-one image has one name, `all-in-one`, and the metric names separate the parts. |
| `service.version` | `1.2.3` |
| `service.instance.id` | A random ID for each start |
| `deployment.environment.name` | `production` or `staging`. Not set for self-hosters. |

The host name and the command line of the process stay out of the export. The services set no version yet (O2).

### Metrics from libraries

| Source | Metrics | Labels that stay |
|---|---|---|
| HTTP server | Duration of requests | Method, route template, status |
| gRPC server | Duration of calls | Service, method, status |
| gRPC client | None. The server side has the same numbers. | |
| HTTP client of the catalog | Duration of requests | `source`, status. The server address goes away, because archive.org uses many hosts. |
| JVM | Memory, garbage collection, threads, processor | Memory pool, type of collection |
| Connection pool | Used, idle, and waiting connections, time to get one | Pool, state |

A view in `services/common` keeps only the labels of [What leaves a service](#what-leaves-a-service). The durations get the
limits 0.05, 0.25, 1, 2.5, 10, and 30 seconds.

### Own metrics

The names start with `artlibrary.`, as the existing metric does. A counter counts events. A gauge has the current value.

| Metric | Type, unit | Labels | Service |
|---|---|---|---|
| `artlibrary.auth.attempts` | Counter | `action`: sign-in, registration, password change. `result`: success, wrong, limited. | library |
| `artlibrary.accounts` | Gauge | None | library |
| `artlibrary.sessions.active` | Gauge | None | library |
| `artlibrary.library.answer.size` | Histogram, bytes | `kind`: own, visit | gateway |
| `artlibrary.gateway.answers.rejected` | Counter | `reason`: account limit, memory, slow browser | gateway |
| `artlibrary.gateway.answer_memory.used` | Gauge, bytes | `kind`: own, visit | gateway |
| `artlibrary.catalog.lookups` | Counter | `kind`: ISBN, search, import. `result`: stored, found, not found, unavailable. | catalog |
| `artlibrary.catalog.source.requests` | Counter | `source`: Open Library, Google Books, covers. `result`: success, limited, error, timeout. | catalog |
| `artlibrary.catalog.source.wait` | Histogram, seconds | `caller`: user, job | catalog |
| `artlibrary.catalog.queue.waiting` | Gauge | `queue`: Open Library, Google Books, covers | catalog |
| `artlibrary.catalog.queue.age` | Gauge, seconds, of the oldest entry | `queue` | catalog |
| `artlibrary.catalog.cover.conversions` | Counter | `result`: success, invalid, timeout | catalog |
| `artlibrary.catalog.covers.size` | Gauge, bytes | None | catalog |
| `artlibrary.federation.calls` (exists) | Histogram, seconds | `direction`: in, out. `method`: a method of the contract, or `Unknown`. `status`, `reason`. | federation |
| `artlibrary.federation.rejected_requests` (exists) | Counter | `step`: 1 value for each check | federation |
| `artlibrary.federation.limited` (exists) | Counter | `limit`: 1 value for each limit | federation |
| `artlibrary.federation.document.loads` (exists) | Counter | `cause`: own (a user or a job of this instance), signature (a call with an unknown key). `result`: success, error, limited. | federation |
| `artlibrary.federation.outbox.waiting` (exists) | Gauge | None | federation |
| `artlibrary.federation.outbox.age` (exists) | Gauge, seconds, of the oldest message to an instance that isn't offline | None | federation |
| `artlibrary.federation.friendships` (exists) | Gauge, only friendships with other instances | `state`: active, paused, confirming, sent, received | federation |
| `artlibrary.federation.paused` (exists) | Gauge | `cause`: rule, account, key. With several causes, the first one counts. | federation |
| `artlibrary.federation.nonces.used` (exists) | Gauge, share of the store | None | federation |
| `artlibrary.backup.age` | Gauge, seconds since the last success | `part`: database, covers | Backup script |

- Each label has a fixed list of values in the code. An unknown value becomes `other`.
- A gauge that counts rows reads the database at most once in 5 minutes. The gauges of `federation` about rows exist only with a domain.
- Budget: at most 5,000 time series for one instance with all services and the server (estimate: about 4,000). A test in
  `services/all-in-one` calls all routes with random IDs and fails when a label has an unknown value or key.

#### Read the metrics of your instance

`deploy/metrics.yaml` starts Prometheus on the server of a self-hosted instance. The services send only metrics to it, and nothing leaves the
server. Add the file to `COMPOSE_FILE` in `deploy/.env`, for example `compose.yaml:compose.server.yaml:metrics.yaml`, and start the instance
again. Prometheus then has a page at `http://localhost:9090`, only for the server itself. From another computer, use an SSH tunnel.

**On an instance with one user, the number of calls shows the visits of friends.**

Prometheus writes `_` in place of a dot and adds the unit and the type to the name:

| Question | Query |
|---|---|
| Do messages wait for an instance that answers? In seconds. | `artlibrary_federation_outbox_age_seconds` |
| How many friendships are paused, and why? | `artlibrary_federation_paused` |
| Which calls fail? | `sum by (direction, status, reason) (increase(artlibrary_federation_calls_seconds_count{status!="OK"}[1d]))` |
| Does somebody send forged calls? | `sum by (step) (increase(artlibrary_federation_rejected_requests_total[1h]))` |
| Does a limit stop calls? | `sum by (limit) (increase(artlibrary_federation_limited_total[1h]))` |

For another collector, set `OTEL_EXPORTER_OTLP_ENDPOINT` to its address.

### Traces

| Topic | Rule |
|---|---|
| Names | The route template or the name of the RPC |
| Fields | The method, the route, the status, the source of books. Never a value from the [forbidden list](#forbidden-labels). |
| Border | A trace ends at the instance (T-089). |
| Database | One span for each transaction, with the name of the operation and without the SQL text |
| Hosted | The services record each trace. The Collector keeps all traces with an error or longer than 2 seconds, and 10% of the others. |
| Hosted, dropped | Health checks and the routes of covers without an error |
| Self-hosted | Each trace, because the load is small |
| Successful visits | Hosted: the Collector drops them, for both directions. Self-hosted: they stay, without the domain and without an account. |

### Logs

| Level | Use | Examples |
|---|---|---|
| `ERROR` | A bug, or a state that needs the administrator | An unexpected exception, a missing cover file, a changed key file |
| `WARN` | A dependency failed, and the service continues | The database or a source isn't available, a rejected signature |
| `INFO` | The life of the process, and actions of the administrator | Start, stop, a migration, a new mode, a key rotation |
| `DEBUG` | Off in each deployment | |

- A successful request writes no line. The metrics count it.
- An action of an administrator has the action and the role, not the account that it changes.
- `LOG_FORMAT=json` writes one JSON object for each event. The default is text, because a self-hoster reads it on the console.
  A machine such as Loki needs no rules for JSON.
- `LOG_LEVEL` sets the level of the own code: `DEBUG`, `INFO`, `WARN`, or `ERROR`. Libraries log from `WARN`, and Flyway, HikariCP,
  and OpenTelemetry from `INFO`.
- `LOG_LEVEL=DEBUG` also turns off the redaction on the console. Use it for a short time only. The export has no `DEBUG` events
  and stays redacted.
- The personal data doesn't disappear when the level goes back. Docker keeps the lines in the log files of the container, up to
  30 MB. To delete them, create the container again. Another log driver can send the lines to another system, which keeps them.

The fields of an event:

| Field | In the text | Always |
|---|---|---|
| `time` | Local time | Yes. In JSON it is UTC. |
| `level` | Yes | Yes |
| `service` | Yes | Yes |
| `logger` | Without the package | Yes |
| `message` | Yes | Yes |
| `trace_id`, `span_id` | Yes | Only in a request |
| `error_class` | The first line of the stack trace | Only with an exception |
| `stack_trace` | Yes | Only with an exception |

The limits:

| Limit | Value |
|---|---|
| Equal warnings or errors | 10 in 1 minute. After the minute, one line has the number of the others. Entries are equal when they have the same level, logger, message, place in the code, and causes with their SQL states. |
| Messages of one library that the log hides | 64 different ones, with the limit above for each |
| Message | 2,000 characters in one line |
| Stack trace | 5 causes with 30 lines each, and 16,000 characters |
| Files of one container | 3 files of 10 MB |

Postgres logs no details of an error and no statement of an error, because both can have the values of a row
(`log_error_verbosity=terse` and `log_min_error_statement=panic` in the Compose file). A log of slow statements isn't set.

- An external Postgres doesn't have these settings, so its log has values such as user names. Its administrator must set both, for
  example with `ALTER SYSTEM SET log_error_verbosity = 'terse'`, `ALTER SYSTEM SET log_min_error_statement = 'panic'`, and
  `SELECT pg_reload_conf()`.
- After a failed migration, the log of the service has only the SQL state and the constraint. The text of the error is in the log
  of Postgres.

### Redaction

Two layers do the same work. The first one is in the services, so it protects the self-hosters and the console too. The second
one is in the Collector, for a library that changes its behavior.

| Data | In the service (done) | In the Collector (OC1) |
|---|---|---|
| Paths | Only the route template in traces and in logs. An unknown route has none. | Delete `url.path`, `url.query`, and `url.full` |
| Search text and ISBN | No query in the span of the HTTP client | The same |
| Tokens, cookies, codes | No header and no body in telemetry | Replace text of 32 or more characters of base64url or hexadecimal, except for the trace ID and the span ID. This also removes UUIDs and cover keys. |
| E-mail addresses and `user@instance` | No address in a log message | Replace the pattern `name@domain` |
| IP addresses | Not in messages. The limits hold them only in memory. | Delete `client.address`, `network.peer.address`, and `server.address`. Replace addresses in messages. |
| Domains of instances | Only in the three cases of the forbidden list | No rule. A pattern would also remove the book sources. |
| Values in database errors | The SQL state and the constraint in place of the message. The driver keeps the details for `LOG_LEVEL=DEBUG`. | Replace `Key (…)=(…)` |

`TelemetryRecorder` in the test fixtures of `services/common` records the exported bytes and the console. The tests search them for
marked values. `FriendPrivacyTest` calls each route of the gateway.

### Retention

| Data | Hosted | Self-hosted with the profile |
|---|---|---|
| Metrics | 14 days | 30 days |
| Logs | 14 days | 7 days |
| Traces | 14 days | 3 days |
| Console logs on the server | 30 MB for each service | 30 MB for each service |

14 days is the retention of the free plan. When the stack runs on an own server, use 90 days for metrics and 14 for the rest.

## Stack for the hosted instance

```
services ──OTLP──▶ Collector on the server ──OTLP over TLS──▶ Grafana Cloud (Germany)
Postgres, host, Caddy ──▶ Collector                             │
                                                                ├──▶ e-mail, push message
external checks from Grafana Cloud ──▶ the public address ──────┘
```

Limits and prices of Grafana Cloud from its [price page][grafana-price], checked on 2026-12-23. The region Germany is
[available without a marketplace][grafana-regions].

| Option | Cost for one month | For | Against |
|---|---|---|---|
| **Grafana Cloud, free plan** | $0: 10,000 active series, 50 GB of logs, 50 GB of traces, 14 days, 3 users, 100,000 API checks | Works while the server is down. No updates. The checks come from outside. | One more company in the privacy notice. The plan can change. |
| Own stack on a second server | €17 to €20 for a CPX22, and a volume | All data stays at Hetzner. The retention is free to choose. | Four more services to update. It needs an external check in any case. |
| Own stack on the same server | €0 | No third party | It is down when the server is down, and it takes 1 to 2 GB of its memory (estimate). |
| Grafana Cloud, Pro plan | From $19 | More series and longer retention | No need at this size |

Recommendation: the free plan in Germany. An outage of the server is the most important alert, and only a system outside the
server can send it. The redaction runs before the data leaves the server.

- T-020 stays valid: the tools are the same Grafana stack, and the format is OpenTelemetry. A move to an own stack changes the
  address in the Collector and imports the dashboards from the repository.
- The Collector has a limit of 256 MB of memory. When it can't send, it holds data for a short time and then drops it. The
  services continue in any case.
- The services know only the address of the Collector. The token for Grafana Cloud is only in the Collector.
- The Collector also reads the host (processor, memory, disk), Postgres through a role with `pg_monitor`, and Caddy without the
  label for the host.
- At 5,000 series, half of the free plan is in use. An alert starts at 8,000.
- Dashboards and alert rules are files in `deploy/observability`. A change in the user interface isn't saved.

### External checks

| Check | Interval | Calls in 31 days |
|---|---|---|
| `GET /api/v1/health` from one region, with the lifetime of the certificate | 1 minute | 44,640 |
| `GET /.well-known/art-library` | 5 minutes | 8,928 |
| The web app: `GET /` | 5 minutes | 8,928 |

The sum is 62,496 calls, below the 100,000 of the free plan. `/health` shows only that the gateway runs. The readiness comes from
inside: the Collector calls `/ready` and the health services every 30 seconds.

## Stack for a self-hoster

| Option | Memory | Decision |
|---|---|---|
| Console logs and the status page in the settings drawer | None | **The default** |
| Compose profile `monitoring` with `grafana/otel-lgtm` | Limit of 1.5 GB (estimate, measure it in O6) | Optional |
| An own endpoint of the self-hoster in `OTEL_EXPORTER_OTLP_ENDPOINT` | None on the instance | Optional |
| Only Prometheus and Grafana | Less, but without logs and traces | Rejected, because it is a second set of files to maintain |

- Most self-hosters have some users and one administrator. Their questions are: does it work, is the disk full, is there a
  backup, can friends reach me? The status page answers them without a new container.
- The all-in-one image and Postgres can run on a small home server. The profile needs more memory than the application.
- Grafana describes the image as made for [development, demo, and testing][otel-lgtm]. For one home server, this is
  acceptable, because the data isn't important and the service doesn't depend on it. The guide states it.
- The profile gets a volume for `/data`, fixed retention, a password from the environment, the port only on
  `127.0.0.1`, and the dashboards from `deploy/observability`.
- The profile is off by default, and no text in the app asks to turn it on.
- The existing profile `observability` for the development becomes this profile, so the repository has one.

## Dashboards

One set of files serves both kinds of instances. Each panel has a link to its runbook.

| Dashboard | Panels | Doesn't show |
|---|---|---|
| Instance health | Ready state of each service, version, restarts, processor, memory, disk, connections of the pools, age of the backups, lifetime of the certificate | |
| Gateway | Requests and errors by route, duration (50%, 95%, 99%), rejected answers, memory of the answers, sign-in results | Addresses, accounts |
| Catalog | Lookups by result, requests to each source by result, wait for the rate limit, length and age of the queues, conversions, size of the covers | ISBNs, titles |
| Library database | Transactions, slow statements by name, locks, dead rows, size of each database, connections, age of the archived log | Values of statements |
| Federation | Calls by direction and status, rejected signatures by step, reached limits, document loads, outbox length and age, pauses by cause, use of the nonce store | Domains, users, pairs, times of single calls. Text on the dashboard: which instance has a problem is in the settings drawer. |

The federation dashboard has intervals of at least 1 hour for the calls of `SharedLibraryService`. A shorter one shows single visits
on a small instance.

## Service levels

The levels are for the hosted instance, measured over 30 days. They are goals of the maintainer, not a promise to users. A
self-hoster has none.

| Level | Goal | Measured by |
|---|---|---|
| The instance is reachable | 99.5%, about 3.6 hours of outage | The external check of `/health` |
| The own library loads | 99.5% without a status of 500 or higher, and 95% in less than 1 second | `GET /library` in the gateway |
| Changes are saved | 99.9% without a status of 500 or higher | Changes under `/library` |
| Changes survive | At most 5 minutes of lost changes | Age of the archived log |

There is no level for lookups, because the sources decide their availability. There is none for visits, because the other
instance decides it. Both have a panel.

## Alerts

"Page" is a push message at any time. "Mail" can wait for the next day.

| Alert | Condition | For | Kind | Runbook |
|---|---|---|---|---|
| Instance down | The external check fails | 3 minutes | Page | [Instance down](#instance-down) |
| Telemetry missing | No data from the Collector | 10 minutes | Page | The same |
| Service not ready | `/ready` or one health service fails | 5 minutes | Page | The same |
| Database down | The check of Postgres fails | 2 minutes | Page | [Database down](#database-down) |
| Errors | More than 2% of the requests with a status of 500 or higher, and at least 20 requests | 10 minutes | Page | [Instance down](#instance-down) |
| Slow library | 95% of `GET /library` take more than 2 seconds | 30 minutes | Mail | [Database down](#database-down) |
| Disk almost full | More than 80% | 1 hour | Mail | [Disk full](#disk-full) |
| Disk full soon | More than 92%, or full in 24 hours by the trend of 6 hours | 10 minutes | Page | The same |
| Database backup too old | More than 26 hours, or no value | 30 minutes | Mail | [Backup failed](#backup-failed) |
| Log archive stopped | More than 30 minutes behind | 15 minutes | Mail | The same |
| Certificate expires | Less than 14 days. Less than 5 days is a page. | 1 hour | Mail | [Certificate expires](#certificate-expires) |
| Memory | A container is above 90% of its limit, or it stopped because of memory | 15 minutes | Mail | [Instance down](#instance-down) |
| Source outage | More than 50% errors of one source, and at least 10 requests | 1 hour | Mail | [Source outage](#source-outage) |
| Source limits us | 10 or more answers with 429 or 403 | 1 hour | Mail | The same |
| Federation not running | `federation` isn't ready | 10 minutes | Page | [Key file missing](#key-file-missing) |
| Many rejected signatures | More than 300 in 1 minute | 10 minutes | Mail | [Federation flood](#federation-flood) |
| Nonce store almost full | More than 80% | 5 minutes | Page | The same |
| Outbox stuck | The oldest message to an instance that isn't offline is older than 12 hours | 1 hour | Mail | [Federation flood](#federation-flood) |
| Many limited sign-ins | More than 100 | 10 minutes | Mail | [Sign-in attack](#sign-in-attack) |
| Series budget | More than 8,000 active series | 1 hour | Mail | Look for a new label |

- Don't page on the error `Unknown proxy?` of the gateway. A client with a private address can cause it with the header
  `X-Forwarded-For`, also without a proxy. Check it one time after a change of the proxy. The error `Proxy without the address of its
  client` always means a wrong setup of a trusted proxy, or a sign-in on the host of the proxy without the proxy.
- The thresholds are a first guess. After 30 days, delete or change each alert that needed no action.
- Certificates have 45 days from [2028-02-16][le-features]. Change the threshold of 14 days to 10 then, because the renewal
  starts at about two thirds of the lifetime.

## Runbooks

The guide has a page for each case with the exact commands. The status page of a self-hosted instance links to the same pages.

### Instance down

1. Check the status page of Hetzner and the console of the server.
2. Look at the state of the containers. When one restarts again and again, read the last lines of its log.
3. After a rollout in the last hour, go [back to the version before](cloud.md#rollback).
4. When a container stopped because of memory, restart it, and then look at the memory panel before you raise the limit.
5. When the server doesn't start, make a new server and attach the volume.
6. Write a notice on the status page after 15 minutes.

### Database down

1. Read the log of Postgres. The usual causes are a full disk, no memory, and a wrong password after a change.
2. With a full disk, use [Disk full](#disk-full) first.
3. With "too many connections", stop the service that has the most.
4. With damaged files, don't start Postgres again. Make a copy of the volume, and restore the backup to a new directory.
5. After the start, check that the services are ready. They connect again by themselves.

### Source outage

1. Look at the result label. `limited` means that the source rejects the instance. `error` and `timeout` mean that it is down.
2. For an outage, do nothing. Existing libraries work, jobs wait, and a user can type a book by hand.
3. For `limited`, check that only one catalog runs and that `CATALOG_USER_AGENT` has a contact.
4. For a quota of Google Books, wait for the next day, or remove the key for some time.

### Key file missing

1. The message in the log has the key ID that the service expects. Don't make a new identity.
2. Check that the volume is mounted and that the owner of the file is correct.
3. Restore the file from the password manager, and start `federation`.
4. When the message names another key, the file is from before a rotation. Use the newer backup.
5. Only when all copies are lost: make a new identity. Then each friend of each user must confirm the new key.

The own libraries work during this time.

### Disk full

1. Find the largest part: covers, database, archived log, container logs, old images.
2. With a large `pg_wal`, the archive doesn't work. Repair the backup first. Never delete files in `pg_wal`.
3. Remove old container images.
4. Make the volume larger. It works while the server runs, and it can't get smaller again.
5. With fast growth of the covers, look for an account with many uploads, and turn off the account.

### Backup failed

1. Start the backup by hand and read its message.
2. Check the S3 key, the size of the bucket, and the free space for the log.
3. After the repair, make a full backup and restore it into a temporary server.

### Certificate expires

1. Read the log of Caddy for the name of the instance.
2. Check the DNS records, the CAA record, and port 443 from another network.
3. After failed tries, wait for one hour. Let's Encrypt has a [limit for failed tries][le-limits].
4. Without a certificate, other instances mark the friends as offline. Nothing is lost, and the messages wait.

### Federation flood

1. Look at the step of the rejected signatures. `NONCE` with a valid signature means a known domain. Other steps mean strangers.
2. For one domain, block it in the settings drawer.
3. For many addresses, check that `FEDERATION_TRUSTED_PROXIES` is correct. Otherwise all callers share one limit.
4. When the own library gets slow, set the mode to `allowlist` for some hours. Existing friendships of other domains pause and
   continue later.
5. For a stuck outbox without a flood, run the self-test. The clock or the certificate is the usual cause.

### Sign-in attack

1. Check that the limits for each source work (C1).
2. Set the registration mode to `CLOSED` for the time of the attack. It needs no restart, see
   [Who can register](run-an-instance.md#who-can-register).
3. Block the networks with the most new connections in the host firewall. The proxy writes no access log, so use the counters of the
   firewall.

## The administrator view

### Two places

| Place | For | Shows |
|---|---|---|
| The settings drawer in the room, second compartment | Each administrator, without other tools | The state of the instance, accounts, invites, federation, key, backup |
| Grafana | The maintainer of the hosted instance, and self-hosters with the profile | Numbers over time, logs, traces |

The app doesn't embed Grafana and doesn't draw charts over time. The compartment for the administrator is a part of the
[design of federation](federation.md#the-door-and-the-visit).

### What the drawer has

| Part | Shows and does | Contract today | Needs |
|---|---|---|---|
| State | Ready or not for each service, database, sources. Free disk space, with a warning at 80%. | `/ready` with a text, no route for it | New: `GET /admin/status` and a status call in each service |
| Version | The running release, and a link to the release notes and to the source | None | A field in `GET /admin/status`. No check for updates by itself (Q11). |
| Registration mode | Open, invite, or closed, and a change without a restart | `PUT /admin/registration`. The mode is in the `library` database, and `REGISTRATION_MODE` is for the first start. | The web part |
| Accounts | User name, display name, role, day of registration, on or off | `AccountAdministrationService` in `library`, and the routes under `/admin/accounts`: list, turn off, delete, one-time link for a new password | The web part |
| Invites | Make one, see the number and the expiry of open ones, revoke one | `POST /auth/invites`. The database has only the hash. | New: list by the day of creation, and revoke |
| Federation of an account | On or off | `ListAccountRules`, `SetAccountFederation`, `PUT /admin/federation/accounts/{accountId}` | F11 |
| Federation mode and lists | Off, open, or allowlist. Block list and allowlist. | `InstanceSettingsService`, `/admin/federation/mode`, `/admin/federation/rules` | F11 |
| Known instances | Domain, reachable or not, last error with its day | `KnownInstance` | F8, F11 |
| Key | Key ID, rotation, confirmation of the backup | `StartKeyRotation`, `ConfirmKeyBackup`, two routes under `/admin/federation/key` | F11, F12 |
| Self-test | The ten checks with the next step | `RunSelfTest`, `POST /admin/federation/self-test` | F11 |
| Backup | Day of the last backup, warning after 2 days | None | New: the backup script writes a file with the time and the parts. `GET /admin/status` reads it. |
| Storage | Size of the databases and of the covers, in total | None | New: fields in `GET /admin/status` |
| Limits of an account | "Has reached a limit", without the numbers | None | New, with C8 |

New routes need the session of an administrator, as the existing ones do. Each service reports its own part, and the gateway puts
them together. So no service reads the database of another one (T-009).

### Actions on an account

An administrator can turn an account off, delete it, and make a link for a new password (P-079).
[Accounts of the instance](architecture.md#accounts-of-the-instance) has the rules.

Each change writes one `INFO` line. The line doesn't name the account, its user, or the administrator (T-113):

| Line | Service |
|---|---|
| `An administrator turned an account off.` | `library` |
| `An administrator turned an account on.` | `library` |
| `An administrator deleted an account.` | `library` |
| `An administrator made a password link.` | `library` |
| `An administrator canceled a password link.` | `library` |
| `The deletion of an account is complete.` | `federation` |

`federation` writes the warning `The deletion of an account isn't complete. The next run tries it again.` when another service isn't
available. When this warning continues, look at the state of `library` and `catalog`. The list of the accounts shows the number of
deletions that aren't complete.

### What it never shows

| Data | Reason |
|---|---|
| The friends, letters, blocks, or friend invites of an account, or their number | P-052 |
| Visits, their number or time, the time of the last contact with an instance | P-049 |
| The number of friendships with an instance | P-052 |
| Which account causes that an instance is in the list of known instances | P-052 |
| The books, reads, ratings, or reviews of an account, or their number | A library is visible to its owner and to friends only (P-009). |
| The time of the last sign-in of an account | On a home instance, it shows the habits of a person. |
| Addresses of browsers | The services don't store them. |
| The private key, passwords, tokens, codes of open invites | They are secrets. An invite shows its code one time. |

An operator with access to the server can read the database. The app and the dashboards don't make it easier, and the privacy notice
names it.

### Product decisions that are open

These points are in [Questions for the hosted instance](cloud-questions.md):

- If the app checks for updates (Q11).
- If the hosted instance has a public status page (Q8).

## Security of telemetry

| Topic | Hosted | Self-hosted |
|---|---|---|
| Who can read it | The maintainer, with a second factor. No shared account, no public dashboard. | The person with access to the server. Grafana listens only on `127.0.0.1` and has a password. |
| Way of the data | TLS from the Collector to Grafana Cloud | Inside the Docker network |
| Token | Write access only, in the Collector | None |
| Input | The Collector listens only on the Docker network, so no stranger can send false data. | The same |

What a compromised dashboard reveals:

- Load over time, versions, names of routes, sizes, the number of accounts, and error messages after the redaction.
- Domains of other instances in log lines for errors and friendship messages, for 14 days. This is the most sensitive part. It
  shows that some user has contact with the domain, not who.
- When a service is weak: missing limits, slow routes, an old version.

What it doesn't reveal: user names, friends, visits, books, passwords, tokens, and addresses of users. It gives no way into the
instance, because the token can only write telemetry and Grafana can't call the instance.

Defaults for self-hosters:

- No service calls the project, Grafana, or the hosted instance. The only calls to the internet are to the book sources and to
  the instances of friends.
- Grafana in the profile sends no usage statistics and checks no updates. O6 sets both.
- A test starts the all-in-one launcher with the default configuration and fails on a call to an unknown host.

## Work packages

Sizes: S changes one part, M changes one service with its contract or all services in a small way, L changes several services.

### For all instances, first for self-hosters

| ID | Work package | Size | Depends on |
|---|---|---|---|
| O1 | Done. Redaction in the services: route templates, no query, database errors, and the test with marked values | M | |
| O2 | Metrics: version, JVM, pools, own metrics, the view for labels, the check of port 8484, the test of the labels | M | O1. The federation metrics need F8 and F10. |
| O3 | Done. Logs: `LOG_FORMAT=json`, limits for the log, and size and memory limits in the Compose file | S | |
| O4 | Administrator status: `GET /admin/status`, list and revoke of invites. Done: the registration mode in the database, and its view model. | L | F11 |
| O5 | Dashboards and runbooks as files | M | O2 |
| O6 | Compose profile `monitoring`, measured memory, guide | S | O2, O5 |

O2 adds its labels to the list in [What leaves a service](#what-leaves-a-service).

The web part of O4 is world objects in the drawer. It belongs to the package of the web app that builds F11.

### For the hosted instance

| ID | Work package | Size | Depends on |
|---|---|---|---|
| OC1 | Collector: redaction, sampling, host, Postgres, Caddy, limits, test of the rules | M | O1, O2, C4 |
| OC2 | Alert rules as files, contact points | S | OC1, O5 |
| OC3 | External checks and the status page | S | C4 |
| OC4 | Exercise: stop the database, fill the disk, remove the key file, block a source on staging, and correct the runbooks | S | OC2, C7 |

### Order

1. O1 and O3 are done.
2. O2 after F8, together with the metrics of federation.
3. O4 with F11.
4. O5 and O6 with the guides of F13.
5. OC1 to OC4 with the packages C4 to C7 of the [hosted instance](cloud.md#work-packages).

## Rejected

| Alternative | Reason |
|---|---|
| The OpenTelemetry Java agent | T-034 |
| Metrics on a Prometheus route of each service | A second way for the same data, and one more port to protect |
| A dashboard for each account | P-049, P-052 |
| A hash of the account ID or of the domain as a label | Somebody with the list of accounts or domains can compute it. |
| An access log for the first weeks | It has the times of visits and the addresses. |
| Usage statistics from self-hosters, also as an opt-in | No decision needs them, and they cost trust. |
| Error tracking with a third service | Logs and traces have the same data. |
| Charts in the room | A room object with numbers over time doesn't look like the library, and Grafana does it better. |

[grafana-price]: https://grafana.com/pricing/
[grafana-regions]: https://grafana.com/docs/grafana-cloud/security-and-account-management/regional-availability/
[otel-lgtm]: https://github.com/grafana/docker-otel-lgtm
[le-features]: https://letsencrypt.org/upcoming-features/
[le-limits]: https://letsencrypt.org/docs/rate-limits/
