# Technical debt

The coordinator adds an item when a review or a work package reports a problem that doesn't block the merge.
A maintenance round takes items from this list. See [Roadmap](roadmap.md#maintenance-rounds).

| ID | Item | Area | Found in | Status |
|---|---|---|---|---|
| D-001 | The CI runner killed the code generator of kotlinx-rpc one time for lack of memory. Limit the Gradle workers and the memory of the build in CI. | CI | WP6a | Open |
| D-002 | `services/all-in-one` compiles the test suites of `shared/client` through a shared source directory. An IDE assigns the directory to one module only. Move the suites to a module `shared/client-testing`. | Build | WP6a review | Open |
| D-003 | The build prints Gradle 10 deprecation warnings. Fix the warnings that come from the scripts of this project. Report the warnings of the kotlinx-rpc plugin upstream. | Build | WP1 | Open |
| D-004 | The repository has no automatic dependency updates. Add a weekly update configuration for Gradle, npm, and GitHub Actions. kotlinx-rpc stays pinned (T-024). | Build | Coordinator | Open |
| D-005 | The `kotlin` script in `web/package.json` ends in `rm -rf node_modules/.vite`. Agents can't run the script under the safety rules. Replace the command with a script that deletes this one fixed directory. | Web | WP4 | Open, after WP5d |
| D-006 | Each library load sends one more `GET /auth/me` to detect another account. Put the account ID in the library response. | Contract | WP5b-1 | Open, after WP5b-1 merges |
| D-007 | The web bundle is larger than 1 MB. Measure the parts (Kotlin, Ktor client, three.js) and split the code. | Web | WP1, WP5a | Open, after WP5d |
| D-008 | kotlinx-rpc is a development build (T-024). Upstream changed the server lifecycle and a package name after this build. Plan the upgrade when a release supports the Kotlin version of the project. | Build | WP1 review | Watch |
| D-009 | The catalog has no test data from the real Google Books service, because no API key exists. Record real answers when a key exists. | Catalog | WP2 | Open, needs a key |
| D-010 | A session cookie renewal and each cover request call `ResolveSession`. Measure the load of a page with many covers on the real stack. | Gateway | WP3 review | Open |
| D-011 | The attempt limits of the library service are in memory. Two processes don't share them, and a restart clears them. | Library | WP3 | Open, before the cloud cluster |
| D-012 | Stored covers aren't served in smaller sizes. A page with many covers downloads images of up to 2,000 pixels. | Catalog | WP2 | Open |
| D-013 | Merged branches and their local worktrees are still present. Remove them after the stakeholder agrees. | Repository | Coordinator | Needs the stakeholder |
| D-014 | A gateway on a public address needs a reverse proxy with TLS and a header timeout. No deployment file has it. | Deployment | WP4 review | Open, before the cloud cluster |
| D-015 | A cover upload without `Content-Length` that breaks in the middle still reaches the catalog. | Gateway | WP4 | Open |
| D-016 | The page policy allows inline `<style>` elements because the design tokens use one. Use a constructable stylesheet and remove `'unsafe-inline'`. | Web, gateway | WP6a | Open, after WP5d |
