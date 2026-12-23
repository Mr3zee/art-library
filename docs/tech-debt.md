# Technical debt

The coordinator adds an item when a review or a work package reports a problem that doesn't block the merge.
A maintenance round takes items from this list. See [Roadmap](roadmap.md#maintenance-rounds).

| ID | Item | Area | Found in | Status |
|---|---|---|---|---|
| D-001 | A CI run failed in the code generators of kotlinx-rpc with "signal: killed". The cause most likely wasn't a lack of memory: the log has a parse error first. Most likely, two JVMs that started at the same time locked the same performance data file, and one JVM wrote a warning into the generated code. | CI | WP6a | Done. The generators have no performance data file and write warnings to the error output. The heaps of the CI build have a limit of 8 GB in total. |
| D-002 | `services/all-in-one` compiles the test suites of `shared/client` through a shared source directory. An IDE assigns the directory to one module only. | Build | WP6a review | Done. The suites are in `shared/client-testing`. |
| D-003 | The build prints three Gradle 10 deprecation warnings for dependencies in multi-string notation. All three come from the kotlinx-rpc plugin, and none from the scripts of this project. | Build | WP1 | Watch. Report the warnings upstream. |
| D-004 | The repository has no automatic dependency updates. | Build | Coordinator | Done. `.github/dependabot.yml` has weekly updates. kotlinx-rpc and grpc-java stay pinned (T-024). |
| D-005 | The `kotlin` script in `web/package.json` ends in `rm -rf node_modules/.vite`. Agents can't run the script under the safety rules. Replace the command with a script that deletes this one fixed directory. | Web | WP4 | Open, after WP5d |
| D-006 | Each library load sends one more `GET /auth/me` to detect another account. Put the account ID in the library response. | Contract | WP5b-1 | Open. The server sends the account ID; the client doesn't use it yet. |
| D-007 | The web bundle is larger than 1 MB. Measure the parts (Kotlin, Ktor client, three.js) and split the code. | Web | WP1, WP5a | Open, after WP5d |
| D-008 | kotlinx-rpc is a development build (T-024). Upstream changed the server lifecycle and a package name after this build. Plan the upgrade when a release supports the Kotlin version of the project. | Build | WP1 review | Watch |
| D-009 | The catalog has no test data from the real Google Books service, because no API key exists. Record real answers when a key exists. | Catalog | WP2 | Open, needs a key |
| D-010 | A session cookie renewal and each cover request call `ResolveSession`. Measure the load of a page with many covers on the real stack. | Gateway | WP3 review | Open |
| D-011 | The attempt limits of the library service are in memory. Two processes don't share them, and a restart clears them. | Library | WP3 | Open, before the cloud cluster |
| D-012 | Stored covers aren't served in smaller sizes. A page with many covers downloads images of up to 2,000 pixels. | Catalog | WP2 | Done. The catalog serves each cover in three sizes. |
| D-013 | Merged branches and their local worktrees are still present. Remove them after the stakeholder agrees. | Repository | Coordinator | Done. The stakeholder agreed, and the merged branches and worktrees are removed. |
| D-014 | A gateway on a public address needs a reverse proxy with TLS and a header timeout. No deployment file has it. | Deployment | WP4 review | Open, before the cloud cluster |
| D-015 | A cover upload without `Content-Length` that breaks in the middle still reaches the catalog. | Gateway | WP4 | Done. The gateway checks that the last chunk arrived. |
| D-016 | The page policy allows inline `<style>` elements because the design tokens use one. Use a constructable stylesheet and remove `'unsafe-inline'`. | Web, gateway | WP6a | Open, after WP5d |
| D-017 | The CI job `images` downloads all Gradle dependencies in each run, because the Gradle cache of the Docker build isn't kept. The two Gradle steps take about 4 of the 5 minutes. One run failed because Maven Central answered 429. | CI | M1 | Open |
| D-018 | `ktor-client-js` brings the npm package `ws` 8.20.1, which has two known vulnerabilities (GHSA-96hv-2xvq-fx4p, GHSA-37g9-w4hg-h9qr). 8.23.0 has the fixes. The browser doesn't use this package. | Web | M1 | Open |
| D-019 | These tests depend on real time: `StalledRequestTest` (43 seconds in total), `ReconnectingChannelTest.clientWorksSoonAfterLongOutage`, `DatabaseProbeTest.givesUpWhenTheDatabaseDoesNotAnswer`, `CatalogServiceTest.slowFirstSourceLeavesTimeForTheSecond`, `CatalogServiceTest.slowCoverDoesNotFailTheLookup`, and `LargeLibraryTest.loadsLargeLibraryInOneMessage`. They make the build slower, and they can fail on a slow runner. | Tests | M1 | Open |
| D-020 | GitHub has no list of the Gradle dependencies, so Dependabot alerts cover only the npm lockfiles. Submit the Gradle dependencies from CI on `main`. | Repository | M1 | Open. The alerts are on. |
| D-021 | The npm updates of Dependabot can fail, because `web/package.json` has a dependency on the output of the Gradle build. A Gradle update can also need a manual update of `kotlin-js-store/yarn.lock`. Check the first run after the merge. | Build | M1 | Open |
| D-022 | When several commits reach `main` during one CI run, GitHub cancels the waiting runs except for the newest one. So a commit on `main` can have no CI result. | CI | M1 | Open |
| D-023 | Dependabot has 11 open alerts. All are in the npm lockfiles: `ws` through the Ktor client (D-018), and build and test tools of Kotlin/JS in `kotlin-js-store/yarn.lock` (`serialize-javascript`, `minimatch`, `glob`, `diff`). The browser bundle doesn't have these packages. Update the packages or pin fixed versions, and close each alert with a reason. | Build | Coordinator | Open |
| D-024 | An owner with a library above a sharing limit (500 shelves, 20,000 items, 1,000 reads for one item) gets no notice. Each friend gets an error. Show the limit in the sharing settings. | Library, web | F3 review | Open |
| D-025 | A user with more than about 60 own friend domains and a very slow DNS server can fill the 64 DNS threads for friends. The load of another friend then waits, and the wait is visible. Nobody tested this. | Federation | F2 | Open, before F15 |
| D-026 | The gateway keeps the complete JSON of a library or of a visit in memory until the browser reads it. | Gateway | F6 review | In progress in F6 |
| D-027 | One account can use up the shared memory for answers of the gateway: 4 slow answers of up to 64 MiB each. Two large answers can block each other while each waits for more memory. Limit each account to a share of the budget. | Gateway | F6 review | Open |
| D-028 | The full browser test suite of the scene (`pnpm test:scale:full`) has no nightly workflow, and nobody ran it after the trim of the pull request subset. | Web, CI | WP5d | Open |
| D-029 | Before the commit that starts a new trace for each request, one trace could hold requests of more than one user. Don't assign older traces or their IDs in log lines to one user. | Gateway | F6 | Note |
| D-030 | Two catalog processes double the request rate to Open Library and count the attempts of a batch job two times. The worker of the batch jobs needs a lease. | Catalog | S2 review | Open |
| D-031 | Batch jobs have no daily limit for Google Books and don't let the lookups of users go first there. One account can use up the quota. | Catalog | S2 review | Open |
| D-032 | The limit of 20,000 waiting ISBNs isn't shared between accounts. 10 accounts with 2,000 ISBNs each block all other accounts. | Catalog | S2 review | Open |
| D-033 | A batch job has no list and no idempotency key. After a lost answer to the start request, the client can't find the job, and the job uses one of the 4 places of the account. | Catalog | S2 review | Open |
| D-034 | Each poll of a batch job returns all editions. Covers can arrive about 17 minutes after the job is finished, and no field shows when the last cover is there. | Catalog | S2 review | Open |
| D-035 | A batch job doesn't store a record that lacks the requested ISBN, but a single lookup does. So a batch job can report "not found" for a book that a single lookup finds. | Catalog | S2 review | Open |
| D-036 | When only the work search of Open Library is down, batch jobs fail. Single lookups continue without the search. | Catalog | S2 review | Open |
| D-037 | Traces contain the search text, ISBNs, and item IDs of requests. Only the paths under `/friends/` are cleaned. Don't export telemetry outside the own network before this is fixed. | Telemetry | Cloud design | Open |
| D-038 | Error messages of the database in logs can contain user names. | Telemetry | Cloud design | Open |
| D-039 | The sign-in limit of 100 attempts each minute is for the whole instance, and the gateway doesn't read the source address. One stranger can block the sign-in of all users. Fix this before a web app is public. | Gateway, library | Cloud design | Open, before a public instance |
| D-040 | An account can't be deleted, exported, or turned off. A forgotten password loses the account. | Library | Cloud design | Open, before a public instance |
| D-041 | The catalog never deletes a cover and doesn't store the account that uploaded it. A library has no limit for the number of books or uploads. | Catalog, library | Cloud design | Open, before a public instance |
| D-042 | The Compose file has no memory limits and no size limit for container logs. Each JVM can take 75% of the memory of the server. | Deployment | Cloud design | Open |
| D-043 | The gateway stops after 5 seconds and cuts running visits and uploads. | Gateway | Cloud design | Open |
| D-044 | `deploy/smoke-test.sh` registers the first administrator, so it can't run on a live instance. | Deployment | Cloud design | Open |
| D-045 | A second process of a service doesn't work today: nonces and limits of `federation`, the rate limiter and the queues of `catalog`, cover files on the local disk, one gRPC connection to one address, and the attempt limits of `library` assume one process. See the packages N1 to N7 in [Hosted instance](cloud.md). | All services | Cloud design | Open, before k3s |
