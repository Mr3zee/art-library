# Hosted instance

This document is the plan for one hosted instance on Hetzner. Nothing in it exists yet.

- The decisions for the stakeholder are in [Questions for the hosted instance](cloud-questions.md). The plan uses the first
  option of each question.
- Telemetry, alerts, and the administrator view are in [Observability and administration](observability.md).
- The IDs in parentheses point to the [decision log](DECISIONS.md) and to [Technical debt](tech-debt.md).

## Summary

| Topic | Decision | Reason |
|---|---|---|
| Topology for the first year | One Hetzner Cloud server with Compose and the separate service images | The services can't run two processes each today, so a cluster adds cost and work but no availability. |
| Next topology | k3s on three servers (T-019) | Rolling updates and restarts on another server need no own tooling there. |
| Trigger for the change | See [When to move to k3s](#when-to-move-to-k3s) | |
| Cost | About €43 to €49 each month without VAT, €51 to €58 with 19% VAT | [Prices](#prices) |
| Database | Postgres 18 on the server, with point-in-time recovery from object storage | Hetzner has no managed Postgres, and the managed offers add at least $19.54 each month. |
| Reverse proxy | Caddy | It gets the certificates and speaks HTTP/2 without TLS to the federation port. |
| Infrastructure as code | OpenTofu with the Hetzner provider, and cloud-init | One tool. The server has no state outside its volume. |
| Role in the protocol | None | [Equal instances](#equal-instances) |

## Equal instances

The hosted instance is one more instance. It has no relay (P-054, T-084), no directory, and no list of instances.

- It runs the same images and the same versions as a self-hosted instance.
- It has one domain and one key, and other instances reach it on the same two paths.
- The software has no default that names the hosted instance: no default friend, no suggested instance, no update check, no
  telemetry address.
- No code path depends on the hosted instance. A setting that only the hosted instance needs is an ordinary environment
  variable with a default for self-hosters.
- When the hosted instance ends, the friendships between all other instances continue. Its users lose their addresses, so
  the export of a library comes before the first public account (C2).

## Prices

All prices are public list prices in euros for one month, without VAT, checked on 2026-12-23. A server price includes one
IPv4 address and 20 TB of traffic.

| Item | Price | Source |
|---|---|---|
| CPX22: 2 shared vCPU, 4 GB, 80 GB | 16.99 in Helsinki, 19.99 in Nuremberg | [Regular Performance][hz-cpx] |
| CPX32: 4 shared vCPU, 8 GB, 160 GB | 30.49 in Helsinki, 35.99 in Nuremberg | The same |
| CPX42: 8 shared vCPU, 16 GB, 320 GB | From 59.49 | The same |
| CCX13: 2 dedicated vCPU, 8 GB, 80 GB | From 36.99 | [General Purpose][hz-ccx] |
| CX33: 4 shared vCPU, 8 GB, 80 GB | 8.99, but the page shows "not available" for all CX and CAX plans | [Cost-Optimized][hz-cx] |
| Volume | 0.0572 for 1 GB | [Third-party list][bitdoze]. The official page shows the price only in a calculator. Check it before the order. |
| Load balancer LB11 | 7.49 | [Load Balancer][hz-lb] |
| Object storage | 6.49, with 1 TB of storage and 1 TB of outgoing traffic. Then 0.0087 for each TB and hour. | [Object Storage][hz-os] |
| Storage Box BX11, 1 TB | 3.20 | [Storage Box][hz-box] |
| Floating IP | 3.00 for IPv4, 1.00 for IPv6 | [Floating IPs][hz-fip] |
| Automatic server backups | 20% of the server price. They [don't include volumes][hz-backup]. | [Billing][hz-billing] |
| Snapshots | 0.0143 for 1 GB | [Regular Performance][hz-cpx] |
| DDoS protection | Free | [DDoS protection][hz-ddos] |

- Hetzner raised its cloud prices on [2026-04-01][hz-april] and again on [2026-06-15][hz-june]. The second change applies to
  new orders and to a change of the plan. So read the price page again on the day of the order.
- A CX33 in place of the CPX32 lowers the cost of the recommended topology to about €22. Check its availability before the
  order.

## Topology

Each option has the same shared part: object storage for the backups (6.49) and a Storage Box for a second copy (3.20).
The range in each cost is Helsinki to Nuremberg.

| | A. One server | A2. One server, managed Postgres | C. Two app servers, one database server | B. k3s on three servers |
|---|---|---|---|---|
| Parts | CPX32, volume of 50 GB | CPX32, volume of 50 GB, Ubicloud Postgres | Two CPX22, one CPX32, LB11, volume of 50 GB | Three CPX32, LB11, two volumes of 50 GB |
| Cost for one month | €43 to €49 | €43 to €49 and [$19.54 or $78][ubicloud] | €85 to €96 | €114 to €131 |
| Loss of a server | All down until the restore, about 1 to 4 hours (estimate) | The same, but the database stays | One app server: no outage. The database server: all down. | No outage with two processes of each service. Otherwise some minutes. |
| Loss of the database | Point-in-time recovery | The provider restores it | Point-in-time recovery | A second Postgres takes over |
| Upgrade | A restart of each service, about 10 to 30 seconds (estimate) | The same | Own scripts for a rolling restart | Rolling restart |
| Services must run two processes | No | No | Yes | Yes, for the gain |
| Work for one maintainer | Low: one host, one Compose file | Low, with a second provider | Medium: three hosts, own scripts | High: Kubernetes upgrades, storage driver, Postgres operator, ingress |

Notes:

- **A with the all-in-one image** on a CPX22 costs €30 to €33. It is the choice for a lower budget. All services then share one
  heap, so a flood of federation calls can stop the own library too.
- **A2:** Ubicloud runs in German data centers of Hetzner. `hobby-1` has a shared vCPU, 2 GB, and 16 GB of storage for $19.54.
  `standard-2` has 2 vCPU and 8 GB for $78. The three roles and databases need an administrator role there.
- **C** doubles the cost and still has one database server. It needs the same changes in the services as k3s.
- **B with one server** costs as much as A, needs the work of Kubernetes, and has no gain in availability. k3s asks for at least
  [2 vCPU and 2 GB for a server node][k3s], and a fault-tolerant control plane needs three server nodes.
- **B with three CPX22** costs €74 to €83. 4 GB for each server leave little memory for two Postgres processes and the JVMs, so
  measure it first.

### Recommendation

Use A for the first year, in Helsinki or Nuremberg:

- One maintainer can restore it from written steps, because the server has only Docker, one Compose file, and one volume.
- The separate images give each service its own memory limit and its own restart. `federation` is the only service that
  strangers reach, and its failure doesn't stop the own library.
- T-019 names k3s. For the first year, a Compose server replaces it. The images stay the same (T-084), so the later move
  changes the deployment files and not the services.

### When to move to k3s

Move when one of these conditions is true and the packages N1 to N7 are done:

| Trigger | Measure |
|---|---|
| Availability | The instance misses 99.5% in two months of one half-year because of a server or a deployment |
| Load | After one resize to CPX42, the processor is above 60% for one hour on each of 7 days, or a service reaches its memory limit |
| Use | More than about 1,000 accounts are active in one week (estimate, check it against the load) |
| People | A second person operates the instance |

A resize comes before the move. It needs a stop of the server for some minutes and no change in the services.

## Two processes of one service

These parts assume one process. The list has one line for each part, checked in the code of this branch. Friendships with
other instances (F8) aren't merged, so check its worker for outgoing messages and its peer list again after the merge.

| Service | State | With two processes | Needs | Package |
|---|---|---|---|---|
| `library` | `InMemoryAttemptLimiter`: attempts for a user name, for a source, and for the instance (D-011) | Twice the attempts. A restart clears the counts. | A table in the `library` database | N1 |
| `catalog` | `RateLimit`: requests to Open Library (D-030) | Twice the allowed rate. Open Library can block the instance. | A shared limiter in the database, or one process that sends all requests | N2 |
| `catalog` | `OpenLibrary.turn`: one lookup at a time | Two lookups share the rate and both can run out of time | The same as the limiter | N2 |
| `catalog` | `IsbnBatchService` and `CoverQueue`: `next()` reads the queue without a claim, and the pauses are in memory (D-030) | Two workers send the same requests and count the attempts twice | A lease, so one process works on each queue | N2 |
| `catalog` | `WorkLoop.wake()` | A new job wakes only the process that got it | A notice through Postgres, or a poll | N2 |
| `catalog` | `CoverFiles`: a local directory | The second process doesn't have the covers of the first one | Object storage, see [Covers](#covers) | N3 |
| `federation` | `NonceStore` | **Security:** a copied request works one time on each process | A shared store for the nonces, or one process for port 8484 | N4 |
| `federation` | `RateLimiter`, `CallCapacity`, `DocumentLoads` | Each limit is twice as high | A shared store, or limits divided by the number of processes | N4 |
| `federation` | `Peers`: pinned keys, block list, and mode in memory | A block or a new key has an effect in one process only | A notice to all processes, and a load at a fixed interval | N5 |
| `federation` | The key file and the steps of a rotation | One process signs with the old key after the rotation | All processes load the new key before the old one ends | N5 |
| `federation` | `VisitLimits`: 2 visits of one account | 4 visits. The memory limit stays correct, because it is for one process. | No change. Accept it. | |
| `gateway` | `AnswerLimits`: 4 answers of one account | 8 answers. The memory limit stays correct. | No change. Accept it. | |
| `gateway` | `/ready` fails when `catalog` or `library` isn't ready | A load balancer removes all gateways at the same time, and the web app is gone too | Another check for the load balancer | N6 |
| gRPC clients of `gateway` and `federation` | One connection to one address | All calls go to one process. A new process gets no calls. | Name resolution with all addresses, and round robin | N6 |
| All with a database | Flyway runs at the start, and the role of the service owns the tables | An old process runs on the new schema for some time | Compatible migrations, see [Migrations](#migrations) | N7 |

These parts work with two processes today:

- Sessions are in the database, and the gateway has no session cache (T-064). So no request needs a sticky route.
- Each change of a library locks the account row, and registrations take an advisory lock.
- The cleanups of `library` and `federation` skip rows that another process locked.
- `SingleFlight`, `CoverConverter`, `SilentConnections`, and `DatabaseProbe` belong to one process.

Only `gateway`, `library`, and the read calls of `catalog` have to run two processes for a library without an outage. One
process of `federation` is enough in the first k3s version. Then N4 can wait.

## Network and exposure

```
internet ──443──▶ Caddy ──HTTP/1.1──▶ gateway :8480 ──gRPC──▶ library, catalog, federation :8483
                    │
                    └──HTTP/2 without TLS──▶ federation :8484
```

### Names and certificates

- The domain of the instance is permanent, because each address of a user has it (P-051).
- The web app, the document, and the federation endpoint use the same host name. One name needs one certificate and one CAA
  record.
- The DNS zone has an A record, an AAAA record, and a CAA record with the ACME account. The time to live is 300 seconds, so a
  move to another address is fast.
- Caddy gets the certificate from Let's Encrypt with TLS-ALPN-01. The default lifetime is 90 days. It goes to [64 days on
  2027-02-10 and to 45 days on 2028-02-16][le-features] (checked on 2026-12-23). So a renewal at a fixed 60 days fails later.
- Keep the data directory of Caddy on the volume. Let's Encrypt gives [5 certificates in 7 days][le-limits] for the same names,
  so a test with a new directory each time can use them up.
- Staging uses another registered domain and the staging service of Let's Encrypt.

### Reverse proxy

Caddy is the proxy, as in the guide for self-hosters. The hosted instance uses the opt-in for the web app on port 443 (T-087).
`deploy/proxies/Caddyfile` has the same rules, and `deploy/two-instances-test.sh` tests it. The file below isn't tested.

**The first account comes before DNS and the firewall rule for port 443**, because it becomes the administrator (T-011). The
maintainer registers it through WireGuard.

```
{
	servers {
		protocols h1 h2
		timeouts {
			read_header 10s
		}
	}
}

library.example {
	header Strict-Transport-Security "max-age=31536000"

	handle /artlibrary.federation.v1.* {
		reverse_proxy h2c://127.0.0.1:8484
	}
	handle /api/v1/ready {
		respond 404
	}
	handle {
		reverse_proxy 127.0.0.1:8480 {
			lb_try_duration 10s
			transport http {
				keepalive 60s
			}
		}
	}
}
```

| Setting | Value | Reason |
|---|---|---|
| HTTP/2 to port 8484 | `h2c://` | gRPC needs HTTP/2 and trailers. The signature of an answer is in the trailers. |
| HTTP/1.1 to the gateway | Default | The gateway serves plain HTTP. |
| Header limit | 16 KiB, the [default][caddy-options] | A federation request has at most 8 KiB of headers. |
| `read_header` | 10 seconds. The default is 1 minute. | The gateway doesn't stop a client that sends its headers slowly (D-014). |
| Idle connections from the browser | 5 minutes, the default | It is above the 75 seconds of the gateway, so the proxy never closes a connection before the gateway does. |
| Idle connections to the gateway | 60 seconds. The [default][caddy-proxy] is 2 minutes. | The gateway closes a silent connection after 75 seconds. A proxy that keeps it longer sends a request into a closed connection. |
| Time limit for an answer | None in the proxy | The gateway has its own limits. The longest call is the upload of a cover with 60 seconds. |
| `lb_try_duration` | 10 seconds | During a restart, a request waits for the new gateway in place of an error. The browser waits 15 seconds. |
| HTTP/3 | Off | One open UDP port less. Turn it on after a measurement. |
| Access log | Off | It has the address and the time of each visit (P-049). |
| `/api/v1/ready` | 404 from outside | The answer names the services, and each call can open database connections. |

- The internal port 8483 is on no public route (T-087). The self-test checks it.
- Caddy has no limit for the connections of one client in the standard build. The host firewall limits new connections for
  each address.
- With a Hetzner load balancer, use a TCP service with the PROXY protocol, and end TLS in Caddy. An HTTPS service of the load
  balancer [speaks plain HTTP to its targets][hz-lb-faq], and its page doesn't mention HTTP/2 or gRPC for them.

### Source addresses

| Part | Today | Needs |
|---|---|---|
| `federation` | Reads `X-Forwarded-For` only from the networks in `FEDERATION_TRUSTED_PROXIES`, from right to left | Set it to the address of the Docker bridge |
| `gateway` | Reads `X-Forwarded-For` only from the networks in `GATEWAY_TRUSTED_PROXIES`, with the same rules (C1) | Set it to the address of the Docker bridge |
| `library` | Counts attempts for a user name, for a source, and for the instance. The gateway sends the source in the request (C1). | |

**One IPv4 address can't block the sign-in of the others.** It has 30 attempts in 1 minute, and the instance has 600, see
[Attempt limits](architecture.md#attempt-limits). With IPv6, five networks with 64 bits use up the limit of their network with 48
bits. Some providers put many customers into one such network, and these customers can block each other. What remains:

| Attack | What it needs | Answer |
|---|---|---|
| Block the sign-in and the registration of all users | For 1 minute: 20 IPv4 addresses, or 4 IPv6 networks with 48 bits. For a longer time: 300 addresses or 60 networks, because of the limit of failures in 15 minutes. One provider has thousands of such networks. | A block of the networks in the firewall, or a limit in the proxy. Existing sessions continue. |
| Block the sign-in of one known user | 10 wrong passwords in 15 minutes, from any source | The user can still sign in from the last 5 places where the app was in use in the last 30 days. Existing sessions continue. The block works in a new place, after 30 days without a use, so also after a session ended by itself, and after a restart until the next use of a session (D-054). |
| Create many accounts in the mode `open` | 20 accounts in 1 day for each address | The mode `invite` |
| Many requests without a password | Many sources | 5 requests in 1 second for each source. A block in the firewall. |
| Delay the load of the instance document by a friend's instance | Five IPv6 networks with 64 bits in the same network with 48 bits as this instance. They use up its limit of 25 requests in 1 second. | A block of the networks in the firewall. |

Caddy uses the network of the host. With a published port of Docker, an IPv6 client can get the address of the bridge as
its source, and then all these clients share one limit. With the complete Docker network in `GATEWAY_TRUSTED_PROXIES`, such a client
could write any source, so the list has only the address of the proxy.

### Firewall

Two layers protect the server. The Hetzner firewall is stateful and works [only on the public interface][hz-fw], not in a
private network.

| Direction | Rule | Reason |
|---|---|---|
| In | TCP 443 and 80, from everywhere, IPv4 and IPv6 | The web app, federation, and the redirect to HTTPS |
| In | UDP 51820 | WireGuard for the administration |
| In | ICMP and ICMPv6 | IPv6 doesn't work without it. |
| In | All others | Closed. SSH is reachable only through WireGuard, with keys only. |
| Out | TCP 443, UDP and TCP 53, UDP 123 | Sources, certificates, images, backups, telemetry, names, time |
| Out | TCP 1024 to 65535, only from the container of `federation` | The document of an instance can name another port. |
| Out | 169.254.169.254, from all containers | Closed. It is the metadata service, and it has the cloud-init data. |

- A Hetzner firewall rule has addresses, not names. So the list of hosts for the catalog stays in the code (T-069), and the
  check against internal addresses for federation stays in [Safe connections](federation.md#safe-connections).
- Docker writes its own firewall rules for published ports, before the rules of the host. So each service publishes its port
  only on `127.0.0.1`.
- In k3s, the servers use a private network. The Hetzner firewall doesn't filter it, so network policies do.

### IPv6

- The server has both address families. Instances at home can have only IPv6.
- The Docker network has IPv6 turned on. Otherwise `federation` can't call an instance that has only IPv6.

### Attacks on the network

| Attack | Protection | What remains |
|---|---|---|
| Large volume | The protection of Hetzner is free and automatic. | It filters traffic, not requests. |
| Many requests to the web app | The limits for passwords and for public requests, the time and size limits of the gateway | One server has a limit. Files of the web app and requests with a valid session have no limit for each source. |
| Many signatures to check | The limits of [federation](federation.md#limits), and a memory and processor limit for the container | New contacts wait. Friends with a known key continue. |
| Many expensive calls of one account | The limits for each account, see [Limits for one account](#limits-for-one-account) | D-027, D-031, D-032 |

A proxy network such as Cloudflare isn't part of the plan. It can read all visits, and it is one more party in the privacy
notice.

## Server

| Part | Memory limit | Reason |
|---|---|---|
| `gateway` | 1.5 GB | A quarter of its heap is for libraries. |
| `library` | 1 GB | |
| `catalog` | 1.25 GB | One decoder can need more than 100 MB. |
| `federation` | 1.25 GB | 256 MB for visits, and 512 MB for the traffic with other instances |
| Postgres | 1.5 GB | `shared_buffers` of 384 MB |
| Caddy, OpenTelemetry Collector | 0.5 GB together | |
| Host and file cache | The rest, about 1 GB | |

The values are a first guess. Measure them in staging.

**Each JVM needs a memory limit.** The images set `MaxRAMPercentage=60`, because a JVM needs about 200 MB outside the
heap. The Compose file of the repository has limits for a server with 4 GB. The table above replaces them.

## Data

### Postgres

- Version 18, as in the Compose file, in a container on the volume. A minor version is an update of the image. A major version is
  a project of its own with `pg_upgrade` and a restore test.
- Three databases with one role each: `catalog`, `library`, and `federation` (T-009, T-031). The gateway has none.
- Each service has at most 10 connections, the default of its pool. Three services use 30 of the 100 connections of Postgres. Two
  processes of each service use 60.
- Size estimate: 1 to 2 KB for one book of one user. 1,000 users with 500 books each need about 1 GB.
- The passwords are different for each role and each environment.

### Backups

| Data | Tool and target | Interval | Kept for |
|---|---|---|---|
| Databases | [pgBackRest][pgbackrest] to object storage, encrypted before the upload | Full each week, differential each day, and the log at least every 5 minutes | 14 days |
| Cover files | restic to object storage, encrypted | Each day | 14 days |
| Second copy of both | A Storage Box in another location | Each week | 4 weeks |
| Instance key | The password manager of the maintainer, and one offline copy | After each rotation | Always |
| Encryption passwords of the backups | The same places as the instance key | After each change | Always |
| Configuration | The repository, without secrets | Each change | Always |

- Goal: at most 5 minutes of lost changes, and at most 4 hours until the instance works again.
- The project of pgBackRest was [archived in April 2026 and continued in May][pgbackrest-back]. Version 2.60.2 is from
  2026-12-21. The fallback is WAL-G 3.0.10, which tests Postgres 18. Read the state of the project again before C6.
- `postgres:18-alpine` doesn't have pgBackRest. C6 builds an image with Postgres and pgBackRest.
- The bucket keeps old versions of its objects for 14 days. So a stolen key of the server can't delete all backups at once.
- The buckets are private and in another Hetzner location than the server.
- The automatic backups of the server are off, because they don't include the volume, and the server has no other data.

Restore drills:

| Drill | Interval | Passes when |
|---|---|---|
| Restore of the latest backup into a temporary server | Each month, by a script | The services start, and the check of a [deployed instance](#after-the-rollout) passes. Federation stays off, so the copy doesn't act as the instance. |
| Restore to a time that the maintainer selects | Every 3 months | A change before the time is there, and a change after it isn't. |
| Complete loss: a new server, a new volume, DNS | Before the first public account, then each year | The instance works in less than 4 hours. |

After a real restore:

1. Delete the accounts again that users deleted after the time of the backup. The list of deleted account IDs is in object
   storage, outside the database.
2. Compare the database with the cover files. A restore can bring back rows without a file.
3. Send the notice of [federation](federation.md#backup-and-restore) to the users: an ended friendship can be active again.

### Covers

For the first year, the covers are files on the volume, and nothing changes in the catalog.

| | Volume | Object storage |
|---|---|---|
| Cost | €2.86 for 50 GB | In the price of the backups, up to 1 TB |
| Two processes of the catalog | No | Yes |
| Change in the catalog | None | N3 |

N3 changes the catalog:

- An interface for the storage of covers, with the directory as the default for self-hosters and with S3 as the second one.
- Reads and writes of complete objects or streams in place of a `FileChannel`.
- The smaller sizes stay a cache, as objects next to the stored cover. The key is the hash of the content, so two
  processes write the same object.
- The gateway still reads covers from the catalog (T-032). A browser never gets an address of the bucket.
- Hetzner bills an object below [64 KB as 64 KB][hz-os-docs]. This matters only for the `small` size.

**Only the deletion of an account deletes a cover.** Another upload without an edition stays forever. The catalog stores who uploaded a
cover. C8 adds a cleanup.

### Instance key

| Topic | Plan |
|---|---|
| Place | `/data/federation/instance.key` on its own directory of the volume, mode 0600, only in the container of `federation` |
| Backup | Separate from the backup of the databases, so one stolen backup doesn't have both |
| Restore | Copy the file back, start `federation`, and compare the key ID with the one in the settings drawer |
| Loss | Never start with a new key by accident: the service doesn't start (T-089). A new identity is a decision with a notice to all users. |
| Rotation | In the settings drawer, once each year and after each suspicion. Then make a new backup and confirm it. |

### Secrets

- The secrets are files on the server, owned by root, outside the repository: the database passwords, the Google Books key, the
  backup passwords, the S3 keys, and the token for telemetry.
- The source of each secret is the password manager of the maintainer. A new server gets them by hand through SSH.
- Secrets are never in cloud-init, because the metadata service returns the cloud-init data to each process of the server.
- The services read secrets from environment variables. A `_FILE` form of each variable (C4) keeps them out of `docker inspect`.
- The S3 key on the server is only for the backup buckets. The Hetzner API token is only on the machine of the maintainer.

### Encryption and location

- All data is in the EU: Hetzner in Helsinki, Falkenstein, or Nuremberg.
- The backups are encrypted before they leave the server.
- The volume isn't encrypted. A key on the same server protects only a lost disk. The privacy notice doesn't claim more.
- A visit from a friend on another instance sends the visible library to that instance, in any country. The user decides it with
  the friendship. The privacy notice names it.

### Deletion of an account

An administrator can delete an account (P-079). [Accounts of the instance](architecture.md#accounts-of-the-instance) has the steps. A user
can't delete the own account yet (C2).

| Data | Deletion |
|---|---|
| Account, sessions, items, reads, shelves | `library` deletes them in one transaction. It keeps the hash of the user name, so that nobody else gets the name. |
| Friendships, letters, blocks, invites | `federation` deletes them and sends `EndFriendship`. The message has the user name, and it stays until it arrives or 30 days are over. |
| Manual editions and uploaded covers | `catalog` deletes them when no other account has them. A cover from before the deletion of accounts existed has no owner, so it stays (C8). |
| Requests and blocks of other users | They keep the name that the other user wrote |
| Editions from the sources | They stay. They aren't personal data of the user. |
| Batch jobs | `catalog` deletes them |
| Backups | The data is gone after 14 days, and after 4 weeks in the second copy |
| Copies at friends | Only the wishlist entry that a friend copied. It has the text of the book and nothing about the user. |

The deletion crosses three databases. It is a job that continues after a failure, not one transaction.

## Releases

### Pipeline

The version of the build is `0.1.0-SNAPSHOT`, and the repository has no release and no published image. C3 adds this:

1. A tag `v1.2.3` starts the release workflow.
2. The workflow runs the build and all tests, and then builds the five images for `amd64` and `arm64`.
3. It runs `deploy/smoke-test.sh` against the new images.
4. It pushes the images to the GitHub container registry with the version as the tag. Public packages are
   [free][ghcr] (checked on 2026-12-23).
5. It adds a list of the contents and a signed statement of the origin to each image.
6. The release notes name each migration that isn't compatible with the version before.

The hosted instance uses the digest of an image, never a tag that can move. Self-hosters use the same images.

### Rollout

The maintainer starts a rollout from the own machine. GitHub has no access to the server.

1. Update staging and run the check after the rollout.
2. Mark a restore point in pgBackRest.
3. Change the digests in the Compose file and pull the images.
4. Restart in this order: `catalog`, `library`, `federation`, `gateway`. A service with a new call starts before its caller.
5. Run the check after the rollout.
6. Watch the errors for 15 minutes.

During the restart of a service, its calls fail for some seconds. Caddy holds the requests to the gateway. The gateway stops
after at most 5 seconds and breaks longer answers, such as a visit or the upload of a cover. C9 lets them finish.

### Migrations

Each service migrates its own database at its start. Rules for a migration of a released version:

- It works with the code of the version before. A column goes away one release after the code that uses it.
- It takes no long lock. A large change of data is a job in the service.
- One release never needs two services to start at the same moment.

### Rollback

- Set the old digests and restart. The database stays on the new schema.
- Flyway ignores migrations that are newer than the code, by its default setting. C7 has a test for it: the version before
  starts on the new schema.
- When a migration destroyed data, restore to the restore point. All changes since then are lost, so this is the last step.

### After the rollout

`deploy/smoke-test.sh` needs an instance without accounts, because it registers the first administrator. It must not run on
the hosted instance. C7 adds a second check with one fixed test account:

- Sign in, load the library, add and remove a manual edition, load the web app and one script.
- Load the document, and run the self-test of federation.
- Call the internal port and `/ready` from outside, and expect a refusal.

### Staging

- Staging is a CPX22 with the same files and another domain. It exists only for a rollout or a drill. 20 hours cost about €0.54.
- It has its own key and its own test data, never a copy of the real data. The restore drill is the exception, and its server is
  deleted on the same day.

### Infrastructure as code

OpenTofu describes the server, the volume, the firewall, the addresses, and the DNS zone. Cloud-init installs Docker and mounts
the volume. The Compose file describes the rest.

- The state of OpenTofu is encrypted on the client and is in object storage.
- The volume and the addresses have a delete protection.
- A change of the server image makes a new server and attaches the old volume.
- Security updates of the host install automatically. A restart for them is at a fixed time each week.

## A public instance with many users

### Registration

Start with the mode `invite` (T-055):

- Only the administrator can make an invite today. A user can't invite a friend to the instance. Q4 in the questions has the options.
- With the mode `open`, everyone can test user names (`USER_NAME_TAKEN`). The limit is 20 tests in 1 hour for each source. The mode needs C8 first.
- The app has no e-mail address of a user. A user who forgets the password needs a one-time link from an
  administrator (P-079).

### Abuse

| Case | Tool today | Needs |
|---|---|---|
| Spam accounts | The mode `invite` or `closed`, and 20 new accounts in 1 day for each source | Nothing more. An administrator can turn off or delete an account (P-079). |
| Friend requests from other instances | Limits for each domain, block list, allowlist, `off` ([federation](federation.md#rules-of-the-administrator)) | F11 |
| Friend requests from own accounts | 20 in 1 day, and the switch for federation of one account (P-052) | F11 |
| Illegal content in a review, a name, or an uploaded cover | An administrator can turn off or delete the account (P-079) | A contact address, and a way to delete one cover (C2) |
| Requests to the sources by one account | 4 jobs with 500 ISBNs each | D-031, D-032, C8 |

- The content of a library is visible only to its owner and to friends. So a report comes from a friend, with the address of the
  user. The administrator has no view of libraries.
- A shared block list with other instances isn't part of the plan. It gives one instance a role (T-084).

### Legal basics

These points need an answer of the stakeholder, and some need a lawyer. This plan gives no legal advice.

- Who is the operator: a person, an association, or a company? Which country?
- Does the instance need an imprint with a postal address?
- Terms of use: minimum age, forbidden content, the end of an account, the end of the service.
- Privacy notice: purposes, legal basis, retention, recipients (Hetzner, the telemetry provider, instances of friends, book
  sources).
- Data processing agreements with Hetzner and with the telemetry provider.
- The process and the time limit for data requests: access, export, deletion.
- The process for a data breach, with the contact at the authority.
- The contact for reports of illegal content.
- The license: AGPL-3.0 gives the users of a modified version a right to its source. The app needs a link to the source of the
  running version.
- The rights in cover images that the catalog stores and serves to many users.

### Limits for one account

The columns show the limits in the code and the proposal for the hosted instance. A self-hoster has no new limit by default.

| Limit | Today | Proposal |
|---|---|---|
| Books | None. Friends can't load a library above 200,000 (D-024). | 20,000 |
| Shelves | None. The same with 500. | 500 |
| Uploaded covers | None | 1,000 covers and 500 MB |
| Uploads in 1 hour | None | 60 |
| Manual editions | None | 5,000 |
| Lookups in 1 minute | None, only the limit for the instance | 30 |
| Friends and sent requests | 500 | 500 |
| Running batch jobs | 4 | 4, and a share of the waiting ISBNs for each account (D-032) |

**The sources are the first limit for growth.** Open Library accepts 3 requests in 1 second from the complete instance. One new
edition needs several requests. A book that the catalog has needs none.

### Cost for one user

The estimate uses €46 each month for topology A, and no support time.

| Active users | Cost for one user in one month |
|---|---|
| 50 | €0.92 |
| 200 | €0.23 |
| 1,000 | €0.05 |

- The cost is almost fixed. Storage for one more user costs less than €0.02 each month: about 1 MB in Postgres, and about 200 MB
  of covers when no other user has the same books (estimate: 0.4 MB for one cover in all sizes).
- 50 GB hold the covers of about 125,000 editions. A volume can grow without a move.

## Work packages

Sizes: S changes one part, M changes one service with its contract or its tables, L changes several services.

### Hosted instance

| ID | Work package | Size | Depends on |
|---|---|---|---|
| C1 | Done. Source addresses in the gateway (`GATEWAY_TRUSTED_PROXIES`), and attempt limits for each source in `library` (D-039) | M | |
| C2 | Accounts: a user deletes the own account and exports the library. Delete a cover. A1 has the actions of an administrator on an account. | L | C8 |
| C3 | Releases: version, images in the registry for two processor types, signed origin | M | |
| C4 | Compose file for a public server: Caddy, memory limits, log limits, IPv6, secrets from files | M | C3, F13 |
| C5 | OpenTofu and cloud-init for the server, the volume, the firewall, and DNS | S | C4 |
| C6 | Backups with point-in-time recovery, the restore script, and the first drill | M | C4 |
| C7 | Check after a rollout, staging, and the test of a rollback | S | C4 |
| C8 | Limits for each account, and the cleanup of covers (D-031, D-032) | M | |
| C9 | Graceful stop: finish visits and uploads before the end of a process | S | |
| C10 | Opening: legal pages, link to the source, runbooks, complete loss drill | M | C1 to C9, O1 to O3, O5, OC1 to OC4 |

The operation of federation on the hosted instance also needs F14, the review of the exposed deployment.

### Two processes and k3s

These packages start only after a [trigger](#when-to-move-to-k3s) is near.

| ID | Work package | Size | Depends on |
|---|---|---|---|
| N1 | Attempt limits in the database (D-011) | S | C1 |
| N2 | `catalog`: shared limit for the sources, and a lease for each queue (D-030) | M | |
| N3 | `catalog`: covers in object storage | M | |
| N4 | `federation`: shared nonces and limits | L | F10 |
| N5 | `federation`: notice of changed peers, rules, and keys to all processes | M | F10 |
| N6 | Balanced gRPC clients, and a check for the load balancer | S | |
| N7 | A separate role and a separate step for migrations | S | |
| N8 | k3s on three servers: OpenTofu, manifests, Postgres operator, move of the data | L | N1 to N3, N5 to N7 |

## Risks

| Risk | Answer |
|---|---|
| Hetzner changes prices or stops a plan again | The plan uses only a server, a volume, and S3. A move to another provider is a restore. |
| One maintainer isn't available | Alerts, a status page, and written steps. An outage of days stays possible. |
| A stranger blocks all sign-ins | Attempt limits for each source (C1). For many sources, a block in the firewall. |
| Open Library blocks the address of the instance | One process of the catalog, a contact in the user agent, and the lookup stops without an effect on existing libraries |
| The domain is lost | Automatic renewal, a lock at the registrar, and a second person with access |
| The key file is lost | Two copies outside Hetzner, and the monthly drill checks one of them |
| Users can't leave | Export and deletion before the first public account |

## Rejected

| Alternative | Reason |
|---|---|
| k3s for the first year | It costs more than twice as much, and the services can't use it. |
| k3s on one server | The work of Kubernetes without its gain |
| Docker Swarm or Nomad | A third platform between Compose and k3s |
| A dedicated server | More power than the instance needs, and a hardware failure needs hands |
| Automatic rollouts from GitHub | A stolen GitHub account would reach the data of all users. |
| Ansible | Cloud-init and Compose cover the few steps on the server. |
| Hetzner load balancer in front of one server | €7.49 for a second hop without a second target |

[hz-cpx]: https://www.hetzner.com/cloud/regular-performance/
[hz-ccx]: https://www.hetzner.com/cloud/general-purpose/
[hz-cx]: https://www.hetzner.com/cloud/cost-optimized/
[hz-lb]: https://www.hetzner.com/cloud/load-balancer/
[hz-os]: https://www.hetzner.com/storage/object-storage/
[hz-box]: https://www.hetzner.com/storage/storage-box/
[hz-fip]: https://docs.hetzner.com/cloud/floating-ips/overview/
[hz-billing]: https://docs.hetzner.com/cloud/billing/faq/
[hz-backup]: https://docs.hetzner.com/cloud/servers/backups-snapshots/overview/
[hz-ddos]: https://www.hetzner.com/unternehmen/ddos-schutz/
[hz-fw]: https://docs.hetzner.com/cloud/firewalls/faq/
[hz-lb-faq]: https://docs.hetzner.com/networking/load-balancers/faq/
[hz-os-docs]: https://docs.hetzner.com/storage/object-storage/overview/
[hz-april]: https://heise.de/-11185981
[hz-june]: https://heise.de/-11333037
[bitdoze]: https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/
[ubicloud]: https://www.ubicloud.com/docs/about/pricing
[k3s]: https://docs.k3s.io/installation/requirements
[caddy-options]: https://caddyserver.com/docs/caddyfile/options
[caddy-proxy]: https://caddyserver.com/docs/caddyfile/directives/reverse_proxy
[le-features]: https://letsencrypt.org/upcoming-features/
[le-limits]: https://letsencrypt.org/docs/rate-limits/
[pgbackrest]: https://github.com/pgbackrest/pgbackrest
[pgbackrest-back]: https://blog.vonng.com/en/pg/pgbackrest-resume/
[ghcr]: https://docs.github.com/en/packages/learn-github-packages/introduction-to-github-packages
