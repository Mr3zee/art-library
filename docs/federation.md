# Friends and federation

This document is the design of milestone 2. It isn't implemented. The IDs in parentheses point to the
[decision log](DECISIONS.md).

- The draft contract is in [drafts/federation/v1](drafts/federation/v1).
- The open product decisions are in [Questions](federation-questions.md). This document uses the recommended
  option of each question and marks it, for example (Q1).

## Overview

```
 instance a.example                                     instance b.example
┌──────────────────────────────┐                      ┌──────────────────────────────┐
│ browser ─▶ gateway           │                      │           gateway            │
│              │ internal gRPC │                      │              │               │
│              ▼               │   signed gRPC / TLS  │              ▼               │
│          federation ─────────┼─────────────────────▶│          federation          │
│                              │                      │           │      │           │
│                              │                      │      library    catalog      │
└──────────────────────────────┘                      └──────────────────────────────┘

 With a relay: the same signed gRPC, inside a TLS connection between the two instances

          a.example ─────outbound─────▶ relay ◀─────outbound───── home server
```

- The new service `federation` owns the instance key, the friendships, and all contact with other instances.
- A user opens the room of a friend. The own instance asks the instance of the friend, and the friend's
  instance checks the friendship on each call (T-018).
- The browser of the visitor contacts only its own instance.
- Two friends on one instance use the same `federation` service without the network. So the friends feature also
  works when the federation with other instances is off.

## Model

### Identities

| Identity | Form | Lifetime |
|---|---|---|
| Instance | A domain, for example `b.example` | Permanent. A change of the domain makes a new instance. |
| Instance key | An Ed25519 key pair | Until a rotation |
| Key ID | The first 26 characters of the lowercase base32 text of the SHA-256 hash of the 32 public key bytes (130 bits) | As the key |
| User | `user@instance`, for example `kim@b.example` | As the account |
| Friendship | 16 random bytes, made by the requesting instance | Until the end. A new friendship has a new ID. |

Rules for an instance domain:

- It is a DNS name in lowercase ASCII (A-labels), with at least one dot, without a port, a path, or a dot at the end.
- An instance rejects any other form and never repairs it. Mastodon removed characters from a domain before the
  check of a signature, so the owner of one domain could act as another instance
  ([CVE-2023-42451][mastodon-cve]).
- The administrator sets the domain one time. The service stores it and doesn't start with another domain,
  because each friend knows the old address.

Rules for a user:

- An instance speaks for all its users. Another instance can't check which user made a request. E-mail, Matrix, and
  ActivityPub have the same trust model.
- A request has only the name of the user. The domain comes from the signature. So an instance can't name a user
  of a third instance.
- A friendship belongs to an account, not to a name. A new account with the name of a deleted account has no
  friendships.

### Key material

| Item | Decision | Reason |
|---|---|---|
| Storage | A PKCS #8 file, `/data/federation/instance.key`, mode 0600. The service creates it at the first start. | A database dump doesn't contain the key. |
| Backup | The setup text and the settings drawer tell the administrator to save the file. | Without the file, each friendship with another instance pauses. |
| Use | The key signs requests, key rotations, and the certificate for the relay path. | One key is simple to pin and to save. Each use signs a text with another fixed prefix, so a signature of one use is never valid for another one. |
| Library | The JDK (`Ed25519` in `java.security`) signs and verifies. Bouncy Castle `bcpkix` makes the certificate. | The project uses JDK 21 and Bouncy Castle. JSSE supports Ed25519 in TLS [since JDK 16][jdk-eddsa]. |

### What is public

| Data | Who can see it |
|---|---|
| The domain, the public keys, and the endpoints | Everyone |
| The feature list and the release | Each instance that sends a valid signature |
| Whether a user name exists | Nobody outside the instance |
| The friends of a user | Only the user. No call returns them. The administrator can read the database. |
| The library of a user | The user and the active friends |

### Friendship states

Each instance stores its own record for each of its users.

| State | Meaning | Next states |
|---|---|---|
| `SENT` | The user sent a request. | `ACTIVE`, `ENDED` |
| `RECEIVED` | The user got a request. | `CONFIRMING`, `DECLINED`, `ENDED` |
| `DECLINED` | The user declined. The sender doesn't know it (Q5). | `CONFIRMING`, `ENDED` |
| `CONFIRMING` | The user accepted, and the other instance doesn't know it yet. | `ACTIVE`, `ENDED` |
| `ACTIVE` | Both users can visit. | `ENDED` |
| `ENDED` | Final. The record stays for 30 days, so a late message can't start the friendship again. | |

```
 instance of the sender                    instance of the recipient
        SENT  ── RequestFriendship ──▶  RECEIVED
                                           │ accept
        ACTIVE ◀── ConfirmFriendship ── CONFIRMING ──(OK)──▶ ACTIVE

        any state ── EndFriendship ──▶ ENDED
```

| Action | Own instance | Message | The other user sees |
|---|---|---|---|
| Send a request | `SENT` for 30 days, then `ENDED` | `RequestFriendship` | A new request |
| Accept | `CONFIRMING`, then `ACTIVE` | `ConfirmFriendship` | The friendship is active |
| Decline | `DECLINED` until the request expires | None | Nothing. The request stays "sent". |
| Cancel a request | `ENDED` | `EndFriendship` | The request disappears |
| Remove a friend | `ENDED` | `EndFriendship` | The friend disappears, without a reason |
| Block | `ENDED`, and the address is on the block list of the user | `EndFriendship`, only when a sent request or a friendship exists | The same as for a removal. For a waiting request, the same as for a decline. |
| Unblock | The address leaves the block list. No friendship returns. | None | Nothing |

Special cases:

- **Both users send a request.** The request with the smaller ID wins. The draft contract has the exact rule.
- **The user sends a request to a person whose request waits or was declined.** This accepts the waiting request.
- **A pause.** An `ACTIVE` friendship has a pause flag when the key of the other instance isn't trusted or an
  administrator blocks the instance. A paused friendship gives no access. The flag isn't a state, because the
  friendship can continue.

### Who learns what

| Step | Instance of the sender | Instance of the recipient |
|---|---|---|
| Request | The request is delivered. It doesn't learn whether the user exists. | The address and the display name of the sender |
| Accept | The display name of the recipient | The request is still valid, or it isn't |
| Decline, block of a waiting request | Nothing | |
| End | The friendship ended, and which side ended it | The same |
| Visit | The library that the owner shows | The name of the visitor and the time (Q8) |

"You can't see the friends of a friend" (P-010) holds because of these rules:

- No message has a list of friends or the number of friends.
- The answer for a room has no friends, no visitors, and no names of other users.
- The error for "no such user", "not your friend", and "friendship ended" is the same.
- These rules also apply between two users of one instance.

What the design can't hide:

| Observer | Learns | Doesn't learn |
|---|---|---|
| The instance of a friend | The friendships between its own users and yours | Friendships with a third instance |
| A curious instance that guesses | Nothing. Each request gets the same answer. | Whether a user or a friendship exists |
| A network observer | The two domains are in contact, the time, and the amount of data | Users and content |
| A relay | The same as a network observer | Users and content |

When an instance has one user, contact between two domains shows a probable friendship. Only an anonymity network can
hide this, and that is out of scope.

### What a friend can read

| Data | Default | Control of the owner |
|---|---|---|
| Shelves with their names and the order | Yes | None. This is the room. |
| Books on the shelves, in the order of the owner | Yes | Hide one book (Q3) |
| Status, custom statuses, format | Yes | Hide one book |
| Reads: ratings | Yes | One switch for the library (Q2) |
| Reads: dates | Yes | One switch for the library (Q2) |
| Reads: reviews | Yes | One switch for the library (Q2) |
| Wishlist cart | Yes | One switch for the library (Q1) |
| Metadata and cover of each visible book, also for a manual edition | Yes | Hide one book |
| Display name | Yes | None |
| Design of the room | In milestone 3 | |

A friend never gets these data: hidden books and their number, the time when a book was added, the revision of the
library, account IDs, sessions, the account that made a manual edition, and other friends.

- The `library` service of the owner applies the switches before the data leaves it. The instance of the reader
  gets no hidden data.
- The switches are the same for all friends. Rules for single friends need groups, and groups are a step to a
  social network.
- The answer doesn't have the revision, because it changes when the owner changes a hidden book. The version in the
  answer is a hash of the visible data.
- When the owner hides the dates, the reads keep their order.

## Discovery and trust

Both instances need a domain and a document, also the one that only visits. The receiver of a request needs the
document of the caller to check the signature.

### Finding an instance

For `kim@b.example`, the instance gets one document:

```
GET https://b.example/.well-known/art-library
```

```json
{
  "version": 1,
  "domain": "b.example",
  "keys": [
    { "public_key": "<base64url, 32 bytes>" },
    { "public_key": "<base64url, 32 bytes>", "signature": "<base64url, 64 bytes, by the key before it>" }
  ],
  "endpoints": [
    { "type": "grpc", "host": "books.b.example", "port": 443 },
    { "type": "relay", "host": "relay.example", "port": 443 }
  ],
  "protocols": ["artlibrary.federation.v1"]
}
```

| Rule | Reason |
|---|---|
| Only HTTPS on port 443 with a certificate from a public certificate authority | The certificate connects the key to the domain. |
| No redirects | An open redirect on the domain must not select the key. |
| At most 16 KiB, at most 5 seconds, at most 20 keys and 4 endpoints | The other side can be hostile. |
| `domain` must equal the requested domain | A copied document must not work for another domain. |
| The last key is the current key. Only the current key is valid. | A replaced key stops at once for each peer that loaded the document. |
| The caller tries the endpoints in order | A direct address is faster than a relay. |
| The document has no users | [WebFinger][rfc7033] answers for single users, and its section 9.3 names the discovery of valid addresses as an abuse. |

- The gateway serves the document of its own instance, because it already serves HTTPS through the reverse proxy.
- The document changes only with a new key or a new endpoint. So a static web server can serve it. A user can have
  the address `kim@example.org` while the service runs on `books.example.org`.
- The cache time is 24 hours. A failure is cached for 5 minutes, then longer up to 1 hour. Matrix recommends similar
  times ([server-server API][matrix-s2s]).

### Pinning a key

The first contact uses the key from the document. The certificate of the domain protects it. Then the instance stores
the key for the domain (a pin). These are the cases for a later document:

| The document has | Action |
|---|---|
| The pinned key as the last key | No change |
| The pinned key, then newer keys, and each signature is valid | A rotation. The instance stores the new key. No user sees it. |
| Any other list of keys | The key changed without proof. All friendships with the domain pause. |

- After a pause, each user sees "The library of this friend has a new lock" and confirms or ends the
  friendship (Q12). The confirmation of one user applies only to the friendships of this user.
- A pause protects against a new owner of an expired domain. The new owner has the domain, but not the old key.
- The combination of both proofs is the point. The certificate alone trusts each new owner of a domain. The pin
  alone fails when an administrator loses the key.

The instance loads the document again in these cases:

- The cache time is over.
- A signature has an unknown key ID. The limit is one load in 5 minutes for each domain.
- A connection fails for all endpoints.

### Rotation and revocation

1. The administrator starts the rotation in the settings drawer.
2. The service makes a key, signs it with the old key, and publishes the document.
3. The service signs with the new key and calls `GetCapabilities` on each instance with a friend. The unknown key ID
   makes the other instance load the document.
4. The service deletes the old key.

The signed text of a rotation is `art-library-key-rotation-v1`, the domain, and the two public keys in base64url,
each on its own line.

There is no separate revocation. A rotation is the revocation:

- A stolen key can sign requests until the peers load the new document. Step 3 makes this seconds for a peer that is
  online. The limit is 24 hours for all others.
- A thief can sign a rotation, but can't publish it without the domain.

For a domain that uses a static document, the administrator uploads the new document before step 3. The settings drawer
shows the text of the document and waits for it.

### Names under a relay

An instance without its own domain gets a name under the domain of a relay (Q10), for example
`home-k7q2mzt4xbwac5vqr3n6bodhya.relay.example`. The part after the last `-` is the key ID of the first key.

- The relay serves the document of the name. The relay controls the domain, so its certificate proves nothing about
  the key.
- So the name itself proves the key. Each instance checks that the first key in the document has the key ID in the
  name.
- The check depends only on the form of the name: the first label ends with `-` and 26 base32 characters. It never
  depends on the document. Otherwise a relay could avoid the check with a document that has another type of endpoint.
- A relay accepts only names of this form under its own domain.
- An instance rejects a document for such a name when the check fails. A relay can't replace the key, also not at the
  first contact.
- A rotation keeps the name, because the list of keys starts with the first key.
- After a theft of the key, the name has no safe rotation: the thief and the owner can both sign one. The instance
  needs a new name.
- The name is too long to type. Users share it with an invite link (Q4).

An instance with its own domain can use a relay too. It publishes the document on any static web host, with the relay as
the endpoint. Then the domain is short and can change the relay.

### Rules of the administrator

| Mode | Contact with other instances |
|---|---|
| `off` | None. The document returns 404. Friends on the own instance work. |
| `open` (default when a domain is set) | All instances except the blocked ones |
| `allowlist` | Only the listed instances |

- An entry is a domain, or a domain with all names under it (`*.example`).
- A block pauses the friendships with this instance. After the unblock they continue.
- A blocked instance gets `INSTANCE_NOT_ALLOWED`. An open block is simpler to support than a silent one, and
  the instance learns nothing about users.
- A blocked operator can use another domain. Mastodon has [the same limit][authorized-fetch]. Here the damage is
  small, because a new domain has no friendships and so no access.

### Rejected

| Alternative | Reason |
|---|---|
| WebFinger for each user | It shows which users exist, and the instance needs no data for a single user. |
| DNS SRV and TXT records | Many home users can't set them, and without DNSSEC they don't protect a key. |
| Keys from a notary, as in Matrix | It is a second trusted party. Matrix needs it for old signed events, and this project stores none. |
| Keys inside each user profile, as in ActivityPub | Each user needs a fetch. When the other server accepts only signed fetches, two servers can block each other. This is the likely cause of [a failed follow between two servers][authorized-fetch-loop]. |
| A key for each user | The instance has all user keys in any case, so they add no protection. |
| A fixed separate port such as 8448 | Port 443 passes most firewalls, and the certificate and the proxy exist already. |

## Transport

### Connection

| Topic | Decision |
|---|---|
| Protocol | gRPC over HTTP/2 with TLS 1.2 or later, on the port in the document (443 by default) |
| Server certificate | A public certificate authority, for the host name of the endpoint |
| Client certificate | None on the direct path. The reverse proxy ends TLS, so a client certificate doesn't reach the service. |
| Proof of the caller | The signature of the request |
| Proof of the receiver | TLS on the direct path. The instance key on the relay path. |
| gRPC-Web | No. It exists for browsers, and only servers use this interface. |
| Compression | Off for requests, because the digest covers the exact bytes. Gzip for the messages of `ReadSharedLibrary`, when the caller accepts it. Off for covers, because a JPEG doesn't get smaller. The size limits apply after the decompression. |

The service has two ports:

| Port | Interface | Callers |
|---|---|---|
| 8483 | Internal gRPC, plaintext | The gateway only. It trusts each caller (T-039). |
| 8484 | `artlibrary.federation.v1`, plaintext HTTP/2 behind the reverse proxy | Other instances. It trusts no caller. |

A single port isn't safe: one wrong path rule in the reverse proxy would open the internal interface to everyone.

The reverse proxy sends the path prefix `/artlibrary.federation.v1.` to port 8484 and all other paths to the gateway:

| Proxy | Works | Setting |
|---|---|---|
| Caddy | Yes | `reverse_proxy h2c://federation:8484`. This is the documented default, because Caddy also gets the certificate. |
| nginx | Yes | `http2 on` and `grpc_pass`. The default limit of 60 seconds between two messages ([documentation][nginx-grpc]) is enough: the relay heartbeat is 25 seconds. |
| Traefik | Yes | The scheme `h2c` for the service ([documentation][traefik-grpc]) |
| Cloudflare proxy | Yes, on port 443 with the gRPC switch ([documentation][cf-grpc]) | Cloudflare can read and change the data. |
| Cloudflare Tunnel | No. A public host name [doesn't support gRPC][cf-tunnel]. | Use a relay for federation. The document can stay behind the tunnel. |
| A proxy with HTTP/1.1 to the service | No | gRPC needs HTTP/2 and trailers. |

### Request signing

The signature follows HTTP Message Signatures ([RFC 9421][rfc9421]) with one fixed profile. The headers are gRPC metadata.

```
content-digest: sha-256=:<base64>:
art-library-destination: b.example
signature-input: sig1=("@method" "@path" "content-digest" "art-library-destination");created=1782212400;nonce="<base64, 16 bytes>";keyid="a.example#<key ID>";alg="ed25519";tag="artlibrary-federation-v1"
signature: sig1=:<base64>:
```

The signed text is the signature base of RFC 9421:

```
"@method": POST
"@path": /artlibrary.federation.v1.SharedLibraryService/ReadSharedLibrary
"content-digest": sha-256=:<base64>:
"art-library-destination": b.example
"@signature-params": ("@method" "@path" "content-digest" "art-library-destination");created=1782212400;nonce="…";keyid="a.example#…";alg="ed25519";tag="artlibrary-federation-v1"
```

| Part | Protects against |
|---|---|
| `@method`, `@path` | The use of a signature for another call |
| `content-digest` ([RFC 9530][rfc9530]) | A change of the message |
| `art-library-destination` | A receiver that sends the request to a third instance. Matrix has the [same field][matrix-s2s]. |
| `created`, `nonce` | A second use of the same request |
| `keyid` | An attack with a key of another instance |
| `tag` | The use of a signature from another application |

Rules:

- The verifier accepts exactly this list of parts in this order. A request can't select a weaker list. RFC 9421
  puts [this duty][rfc9421-profile] on the application.
- The digest covers the gRPC content: one byte 0, four bytes with the length, and the message. This content is
  complete before the call starts, because all calls except `RelayService.Connect` have one request message.
- The signer hashes the bytes that it sends, and the verifier hashes the bytes that it got. No side serializes the
  message again. Protobuf has no unique encoding.
- `Connect` has no `content-digest`. The verifier selects this second list of parts by the path and never by the
  content of the request.
- `@authority` isn't in the list. A reverse proxy and a separate host for the endpoint can
  change it, and the verifier then needs to know the original value.
- The answer has no signature. TLS protects it, and nobody stores or forwards it.

The verifier does these checks in this order, from cheap to expensive:

1. The size of the headers, then the size of the message.
2. The format, the tag, the algorithm, and the destination.
3. `created` is at most 5 minutes away from the own clock.
4. The rules of the administrator for the domain in `keyid`.
5. The rate limit for the source address when the key isn't in the cache.
6. The key. This can load the document of the caller.
7. The signature and the digest.
8. The nonce. The verifier keeps each nonce for 10 minutes, and only after a valid signature.
9. The rate limits for the domain and the user.

For a blocked domain, step 6 uses only a stored key and loads nothing. Without a valid signature, the answer is
`KEY_UNKNOWN` and not `INSTANCE_NOT_ALLOWED`. So a stranger can't find out which domains are blocked.

- After step 3 fails, the reason is `CLOCK_SKEW`, and the HTTP header `date` has the time of the receiver. The settings
  drawer shows "The clock of this server is wrong".
- The nonces are in memory. After a restart, a request can be used a second time for 5 minutes. Each changing call
  is idempotent, so this has no effect. For a read, the attacker needs the content of a TLS connection in any case. For
  the same reason, several processes in the cloud don't need to share the nonces.

How others do it:

| System | Mechanism | Lesson |
|---|---|---|
| [Matrix][matrix-s2s] | A signature over a JSON object with method, path, origin, destination, and content | The destination is part of the signature. There is no time and no nonce, so a request has no end of validity. |
| [Mastodon][mastodon-security] | An old draft of HTTP signatures, now RFC 9421. A signed date is valid for 12 hours. | Servers must still support the old draft next to the RFC. So this project starts with the final RFC and one profile. |
| ActivityPub in general | The receiver fetches the key and the actor on demand | One post makes [thousands of servers fetch one address][mastodon-stampede]. Here one visit causes one read, and nothing is sent to all peers. |

Implementation: `services/common` gets a signer and a verifier of about 200 lines on the JDK. A gRPC interceptor needs
the raw bytes of the message, which the providers of T-033 can add. The tests use the vector B.2.6 from the RFC.

### Authorization

The receiver decides each request with these data, in this order:

1. The domain, from the signature.
2. The friendship with this ID and this domain. It must be `ACTIVE` and not paused.
3. The reader in the request must be the friend in the record.
4. The switches of the owner.

The receiver doesn't get a session, a password, or a token of the reader. The instance of the reader checks the session
and is responsible for the user name.

### Limits

| Limit | Default |
|---|---|
| Headers of a request | 8 KiB |
| Message of a request | 64 KiB |
| Message of a response | 1 MiB |
| Shared library, complete stream | 64 MiB |
| Cover | 8 MiB |
| Open connections from one source address | 20 |
| Calls at the same time in one connection | 32 |
| Calls from one instance | 600 in 1 minute |
| Library reads for one friendship | 30 in 10 minutes |
| Library streams at the same time, sent | 4 for one instance, 16 in total |
| Library streams at the same time, received | 256 MiB of memory in total. A visit over the limit gets `RESOURCE_EXHAUSTED`. |
| Friend requests from one instance | 60 in 1 hour |
| Friend requests from one user, checked by the own instance | 20 in 1 day |
| Waiting requests for one user | 100. More requests are dropped without a sign. |
| Friends of one user | 500 |
| Documents of unknown domains | 30 in 1 minute, and 5 for one source address |

- The source address comes from `X-Forwarded-For` only when the request comes from a configured proxy. Behind a
  proxy that isn't configured, the limits for a source address apply to the proxy, so the settings drawer shows a warning.
- The 64 MiB limit of `services/common` stays for the internal interface only.

### Time limits

| Call | Limit |
|---|---|
| Browser to gateway, for a visit | 35 seconds |
| Gateway to `federation`, for a visit | 32 seconds |
| `federation` to another instance: connect | 5 seconds |
| `federation` to another instance: load the document | 5 seconds |
| `ReadSharedLibrary` | 30 seconds in total, 10 seconds between two messages |
| `ReadSharedCover` | 15 seconds in total |
| All other calls | 10 seconds |

A home server with an upload rate of 10 Mbit/s sends 3 MB in about 3 seconds. The library of 2,000 books without long
reviews has about 1 to 2 MB (estimate: 500 to 1,000 bytes for each book).

### Retries and delivery

- A read has one retry after `UNAVAILABLE`, when the stream has no message yet and the time limit allows it. The user
  can pull the lamp cord for another try.
- The messages of a friendship go through a table of outgoing messages (an outbox) in the same transaction as the
  change of the record. A worker sends them.
- For one friendship, the messages keep their order. An `EndFriendship` removes waiting messages before it.
- The delay after a failure is 1 minute, then twice as long each time, up to 6 hours, with a random part of 20%. The
  worker stops after 30 days.
- After five failures in a row, the instance counts as offline. The worker then sends one message as a test and keeps
  the other ones.
- Each call is idempotent through the `friendship_id`. The table in [Friendship states](#friendship-states) has no
  way back from `ENDED`.

A lost `EndFriendship` isn't a risk: the instance that ended the friendship already refuses each read. The other
instance ends its record when it gets `NOT_FRIENDS`.

### Rejected

| Alternative | Reason |
|---|---|
| Only mutual TLS | Most reverse proxies end TLS. A self-hoster can't change that on a hosted proxy. |
| A signed envelope message around each request | It hides the types from gRPC tools, and a standard for this exists. |
| JWT for each request | It doesn't cover the message, or it needs an extra claim that is the same as `content-digest`. |
| Trust without a signature after a handshake | A session state between instances breaks after each restart. |

## Relay

### Roles

A relay is a separate service, `services/relay`, with its own image. The cloud cluster runs one (T-019). Everyone with a
public address can run one. The relay of the cluster has no special rights: a home server selects its relay by
address, and no list of relays is in the code.

```
 a.example                       relay                       home server
     │                             │ ◀──── Listen ────────────── │   stays open
     │ ── Connect(open: home) ───▶ │                             │
     │                             │ ───── incoming(id) ───────▶ │
     │                             │ ◀──── Connect(accept: id) ─ │
     │ ◀════════ TLS 1.3 between a.example and the home server ═▶│
     │ ◀════════ signed gRPC inside this TLS connection ════════▶│
```

1. The home server connects out on port 443, calls `Listen`, and keeps the stream open.
2. The relay checks the signature. It checks the name against the key for a name under the relay.
3. Another instance calls `Connect` with the domain of the home server.
4. The home server gets a connection ID and calls `Connect` with it.
5. The relay copies bytes between the two calls.

Both `Listen` and `Connect` are normal gRPC, so each network that allows HTTPS works. The home server opens no port. The
[relay of Syncthing][syncthing-relay] has the same structure: a waiting connection, an invitation, and TLS between the
devices inside the session.

### Protection from end to end

The bytes in `Connect` are a TLS 1.3 connection between the two instances:

- Each side has a self-signed certificate with its instance key. The service makes it at the start.
- Each side requires exactly one certificate from the other side. Only its public key has a meaning. The names, the
  dates, and the issuer have none.
- The side that opens the connection knows the domain that it wants. It accepts only the current key of this domain.
- Only TLS 1.3 with ALPN `h2` is valid. There is no resumption and no early data, because early data can be sent twice.
- The accepting side learns the domain of the caller only from the first signed request. So it accepts each Ed25519
  key in the handshake, and then closes the connection when a request has a signature of another key. It also closes a
  connection without a valid request after 5 seconds.
- The requests inside have the same signature as on the direct path. So the service has one code path for the check.

A test on JDK 21 confirmed the handshake: two Ed25519 certificates, mutual authentication, a check of the pinned key, and
ALPN `h2`. A wrong key ended the handshake. The test used JSSE sockets, not the Netty transport of gRPC.

Implementation: gRPC connects to a local socket on `127.0.0.1`, and a small bridge copies the bytes into the `Connect`
call. The gRPC client and server must use the JDK provider for TLS (`SslProvider.JDK`), because this is the tested one.

### What a relay can do

| A relay can | A relay can't |
|---|---|
| See the domains and IP addresses of both sides | See users, requests, or books |
| See the time and the amount of data | Change or add a request |
| Refuse or delay connections | Take the place of an instance |
| Serve an old document for a name under it | Serve a wrong first key for a name under it |

### Limits and cost

| Limit for one registered instance | Default |
|---|---|
| Connections at the same time | 20 |
| Duration of a connection | 15 minutes, or 2 minutes without data |
| Data in one connection | 256 MiB |
| Data that the instance sends in one month | 20 GiB |
| Rate | 20 Mbit/s |

- The idea of limits on duration and data comes from [libp2p circuit relay v2][libp2p-relay].
- Each side uses its own monthly limit for the data that it sends. So a stranger can't use up the limit of a home
  server. A caller without a registration has a limit of 2 GiB.
- The operator selects who can register: everyone, only holders of a token, or a list (Q9). A caller of `Connect`
  needs no token, but it needs a valid signature.
- A relay stores registrations in memory, and tokens, blocks, and monthly counts in Postgres. The relay writes no log
  of single pairs of instances by default.
- Cost: a cloud server in the EU has 20 TB of outgoing traffic each month, and 1 more TB costs 1 euro
  ([Hetzner][hetzner-traffic]). With 5 MB for one visit (an estimate), 20 TB is 4 million visits. Traffic isn't the
  problem. Abuse and support are.

### When the relay is down

- The own library works, because it doesn't use the relay.
- Friends can't visit an instance behind the relay. They see "The library of your friend isn't reachable".
- The instance behind the relay can still visit friends with a direct address. Their first contact needs the document, and
  a cached document works for 24 hours.
- Friendship messages wait in the outbox for up to 30 days.
- The home server connects again after 1 second, then with longer pauses of up to 2 minutes, with a random part.
- An instance with its own domain can have two relays in the document. A name under a relay ends with the relay. The
  settings drawer states this before the setup.

### Limits of the relay for the user

A relay carries only federation. It doesn't make the web app reachable from outside the home network.

### Rejected

| Alternative | Reason |
|---|---|
| A relay that reads and forwards requests | It can read each library. |
| TLS passthrough by server name (SNI) | The relay needs its own port 443 without a proxy, and each home server needs a public certificate. |
| Noise protocol | It fits technically, but gRPC and the JDK support TLS without new code. |
| TURN | It is built for media over UDP, and gRPC needs a stream. |
| A direct connection through NAT (hole punching) | It fails in some networks, so a relay is needed in any case. The amount of data is small. |
| WireGuard or Tailscale as a requirement | Both sides must be in one network. Friends who have one can use it with `FEDERATION_ALLOW_PRIVATE_ADDRESSES`. |
| A mailbox on the relay for messages | The relay would store data of users. The outbox does the same work. |

## Reading the library of a friend

### Calls

| Step | Call |
|---|---|
| 1 | The browser calls `GET /api/v1/friends/{friendId}/library` on its gateway. |
| 2 | The gateway checks the session and calls `federation` with the account ID and the friend ID. |
| 3 | `federation` checks its own record, then calls `ReadSharedLibrary` on the other instance. |
| 4 | The other `federation` checks the signature and the friendship. It gets the filtered library from its `library` service and the editions from its `catalog`. |
| 5 | The messages return as a stream. The first `federation` checks each value and gives the complete result to the gateway. |

- A stream needs no page tokens and no stored snapshot, and it has the data of one moment. The room needs all books
  before it can draw the shelves.
- The first message has all shelves, so a later client can draw the empty bookcase first.

The reader's instance doesn't trust the content:

- It checks each text, list, color, date, and size against the limits in `shared/domain`. It rejects the complete answer
  when a value is wrong, because a partial room would show a wrong library.
- It removes control characters and characters that change the text direction from all texts.
- The app shows all texts as text and never as HTML or as a link.

### Covers

A cover goes through the instance of the reader. The browser never contacts another instance:

- The friend's instance doesn't get the IP address or the cookies of the visitor.
- The page policy stays "images only from the gateway".

Steps:

1. The browser calls `GET /api/v1/friends/{friendId}/items/{itemId}/cover`.
2. When the own catalog has a cover with the same hash, the gateway uses it. Two instances with the same release and
   the same source image have the same bytes.
3. Otherwise `federation` calls `ReadSharedCover`. The friend's instance checks the friendship and the visibility of
   the item.
4. `federation` compares the SHA-256 hash, the JPEG signature, and the size in the JPEG header (at most 2,000 × 2,000)
   before it sends the first byte to the browser.

The room draws the spines from `dominant_colors`. So a visit loads a cover only when the visitor looks at a book, and not
2,000 covers. Smaller covers (D-012) can follow as an optional field.

A signed address for the browser is rejected: it shows the visitor to the friend's instance, and it works for everyone who
has the address.

### Manual editions

A manual edition has metadata that the owner typed and a private cover. It is visible to a friend only as part of a
visible item. The reader's catalog doesn't store it. The answer has no ID of the edition and no creator.

### Caching

| Data | Reader's instance | Reader's browser |
|---|---|---|
| Library | Never stored. In memory only during the request. | In memory while the room is open. `Cache-Control: no-store`. |
| Cover | Never stored | `private, max-age=900` |
| Address, display name, and state of a friend | Stored until the end of the friendship | In memory |
| Document and features of an instance | 24 hours | |

- Logs and traces have no titles, reviews, or user names of a friend.
- After `ENDED`, the instance removes the display name at once. The record stays for 30 days with the ID and the
  address.

### "Takes effect at once"

The end of a friendship has this exact meaning:

1. The user removes the friend, and the own instance commits the change. This is the moment of the end.
2. Each call of the friend that starts after this moment gets `NOT_FOUND`. The own instance doesn't need the other
   instance for this.
3. A running stream ends before its next message. A message has at most 1 MiB.
4. A room that is open on the screen of the friend stays visible until the app asks again. The app asks at least every
   5 minutes and when the window gets the focus. The request has the version of the room that the app has, so an
   unchanged room costs one small message. After `NOT_FOUND`, the visitor returns to the own room.
5. A cover in the cache of the browser stays for at most 15 minutes.

The same rules apply when the owner hides a book or changes a switch.

The design can't take back what a friend already saw. A changed instance can store a copy. The settings drawer
states this next to the switches.

### Rejected

| Alternative | Reason |
|---|---|
| A copy on the reader's instance with updates | The copy stays after the end of the friendship (T-018). It also needs a message for each change. |
| A cache with a short time on the reader's instance | It makes "at once" false, and one visit is one read. |
| Pages with a token | The owner's instance must keep a snapshot, or the pages have data of different moments. |
| Direct connection from the browser to the friend's instance | It needs CORS, a token for the user, and shows the IP address. |

## Versions and stability

### Rules for the contract

The package `artlibrary.federation.v1` is frozen when the first release with federation is published. After that:

| Change | Allowed in v1 |
|---|---|
| A new optional field, a new call, a new enum value, a new feature name | Yes. The old behavior stays valid without it. |
| A new reason in `art-library-reason` | Yes. An unknown reason means only the gRPC status. |
| A lower limit, or a new required field | No |
| The removal, the new type, or a new meaning of a field | No |
| The reuse of a field number or name | No. A removed field in a later version gets `reserved`. |

- CI compares the contract with the last release: `buf breaking` with the category `WIRE_JSON`. The
  [documentation][buf-breaking] recommends this level as the minimum.
- CI also runs the last two published images against the current build in both directions.
- The document and the signature profile are part of the contract. The names `version: 1` and
  `artlibrary-federation-v1` change only with an incompatible change.

### Negotiation

1. The document lists the protocol packages. The caller uses the newest one that both sides have.
2. `GetCapabilities` lists the optional features. The caller doesn't use a feature that isn't in the list.
3. `UNIMPLEMENTED` means the same as a missing feature.

No code compares release numbers. A hostile or changed release number has no effect.

The first feature is `friend-invites`. A later one is `room-design`.

### Deprecation

- A new package version runs next to the old one for at least 12 months and at least two releases.
- The release notes and the settings drawer show the end date of the old version.
- When no common version exists, the friendship stays, and the friend sees "This library speaks an older language. Its
  administrator must update it".
- A security problem can end a version earlier. The release notes then give the reason.

### The guarantee

This is the text for the self-hoster:

> - Two instances with releases that are at most 12 months apart can exchange friendships and visits.
> - An update never needs an action from your friends.
> - A friendship survives an update, a restart, a new IP address, a new endpoint, a new relay for an own domain, and a
>   key rotation.
> - A friendship doesn't survive a new domain. A lost key needs a confirmation from each friend.
> - An instance that is offline for up to 30 days loses no friendship message.
> - The hosted instance uses the same contract, the same limits, and the same rules as your instance.

## Threats

| Threat | Mitigation | What remains |
|---|---|---|
| **Malicious instance** asks for foreign data | Each read needs an active friendship with this instance. The covers go by item. | It can act as each of its own users and store what they can see. |
| Malicious instance sends hostile data | Limits, checks of each value, the hash of each cover, text only | A book list with false data. It is the library of that instance. |
| Malicious instance selects internal addresses (SSRF) | Port 443 or a valid port in the document, no redirects, no private, local, or link addresses. The connection uses the checked IP address and doesn't ask DNS again. | Requests to public addresses |
| **Malicious user on an honest instance** | The limit of 20 requests in 1 day, the block list, no text in a request. The administrator can stop federation for one account (Q11). | A display name with an insult. The app always shows the address too. |
| **Network attacker** | TLS, the signature, the nonce, the destination | The two domains and the time |
| Attacker with control of DNS or a wrong certificate | The pin after the first contact | The first contact. Friends can compare the key ID in the settings drawer. |
| TLS proxy of a third party | None. It is part of the instance for this design. | It reads and changes the direct traffic. A relay endpoint avoids it. |
| **Compromised relay** | TLS between the instances, the key in the name | Refused service, and data about contacts |
| **Compromised instance key** | Rotation, and the domain as a second proof | Requests of the thief until the peers know the new key, at most 24 hours |
| Compromised server | None | The attacker has everything that the instance has. |
| **New owner of a domain** | The key pin pauses the friendships | New friendships are possible with the new owner. The app shows "New lock" for a known address. |
| **Spam friend requests** | Limits for instance and user, no free text, block, the allowlist mode, one quiet place in the room without a sound | A stranger with many domains can send single requests. |
| **Enumeration of users** | The same answer before the lookup, no user in the document, no WebFinger | A user sees the acceptance of a request |
| **Denial of service** | Cheap checks first, limits, few streams at the same time, separate ports and separate thread pools for own users and for other instances | A large attack on the network of a home server. A relay or a proxy can hide its address. |
| Attack on others through this service | One document for each domain with a cache, limits for unknown domains | 30 small requests in 1 minute |

Out of scope:

- Protection of a library against the administrator of the own instance or of a friend's instance.
- Protection against a friend who copies the screen or the data.
- Anonymity against network observers.
- Proof that a review or a rating is true.
- A move of an account between instances.

## Operations

### Configuration

| Variable | Default | Used by |
|---|---|---|
| `FEDERATION_DOMAIN` | None, federation is off | federation, gateway |
| `FEDERATION_MODE`: `off`, `open`, or `allowlist` | `open` when a domain is set | federation |
| `FEDERATION_PUBLIC_ENDPOINT` | `<FEDERATION_DOMAIN>:443`. Empty with a relay. | federation |
| `FEDERATION_RELAY` | None. `host:port` of the relay. | federation |
| `FEDERATION_RELAY_TOKEN` | None | federation |
| `FEDERATION_KEY_FILE` | `./data/federation/instance.key` | federation |
| `FEDERATION_TRUSTED_PROXIES` | None. A list of networks. | federation |
| `FEDERATION_ALLOW_PRIVATE_ADDRESSES` | `false`. For tests and for a private network. | federation |
| `FEDERATION_CA_FILE` | None. One more certificate authority for tests and private networks. | federation |
| `FEDERATION_GRPC_HOST`, `FEDERATION_GRPC_PORT` | `127.0.0.1`, `8483` | federation |
| `FEDERATION_EXTERNAL_HOST`, `FEDERATION_EXTERNAL_PORT` | `127.0.0.1`, `8484` | federation |
| `FEDERATION_DB_URL`, `FEDERATION_DB_USER`, `FEDERATION_DB_PASSWORD` | As for the other services | federation |
| `FEDERATION_ADDRESS` | `127.0.0.1:8483` | gateway |

With `FEDERATION_RELAY` and without `FEDERATION_DOMAIN`, the service makes a name under the relay at the first start.

The block list and the allowlist are in the database. The administrator changes them in the settings drawer without a
restart.

### What the administrator sees

- The own address, the key ID, and a copy button for the document.
- A self-test: the document from outside, the endpoint, the clock, and the relay. The instance calls its own public
  address, or asks the relay.
- For each known instance: the domain, the number of friendships, the last contact, the last error, and the state of
  the key. The list has no user names.
- The block list, the allowlist, and the rotation of the key.
- The number of waiting friend requests, without names.

### Logs and metrics

| Metric | Labels |
|---|---|
| Calls between instances: number and time | Direction, call, status, reason |
| Rejected signatures | Reason |
| Outgoing messages: waiting, and the age of the oldest | |
| Friendships | State |
| Relay: connected or not, connections, bytes | |
| Loads of documents | Result |

- A domain isn't a label, because a stranger can create any number of them. The domain is in the log line.
- A log line has the domain, the call, the status, and the trace ID. It doesn't have user names, friendship IDs,
  titles, or signatures.
- A trace ends at the border of the instance. The service doesn't send `traceparent` to another instance and ignores a
  received one.

### Health

- The service is ready when it reaches its database.
- An offline peer or relay doesn't change the readiness. A restart doesn't repair them.
- The gateway stays ready when `federation` isn't available. The own library works, and only the friends routes
  return 503.

### Test with two local instances

`deploy/compose.federation.yaml` starts:

| Container | Role |
|---|---|
| `postgres` | One server with the databases of both instances |
| `a`, `b` | Two all-in-one instances with the domains `a.test` and `b.test` |
| `caddy` | TLS for both domains with its internal certificate authority. It has both names on the Compose network. |
| `relay` (profile `relay`) | A relay for `relay.test`. A third instance without a published port uses it. |

- Both instances have `FEDERATION_ALLOW_PRIVATE_ADDRESSES=true` and the certificate of Caddy in `FEDERATION_CA_FILE`.
- The published web ports are `127.0.0.1:8490` and `127.0.0.1:8491`. A cookie doesn't depend on the port, so use two
  browser profiles, or `localhost` for one instance and `127.0.0.1` for the other one.
- A test in `services/all-in-one` starts two instances in one process with a fake document source. It needs no Docker.

## Changes in the existing services

| Part | Change |
|---|---|
| `federation` (new) | All of this document except the relay. Database `federation`. |
| `relay` (new) | The relay. An instance doesn't need it, so the all-in-one image doesn't have it. |
| `library` | `AccountService.FindAccount` by user name, for `federation` only. New `SharingService`: `GetSharedLibrary`, `GetSharedItem`, `GetSharingSettings`, `UpdateSharingSettings`. `LibraryService.SetItemHidden`, which returns a `LibraryChange`. `Item.hidden`. |
| `catalog` | None. `GetEditions` and `ReadCover` are enough. |
| `gateway` | The routes below, the document, and the administrator routes. `federation` isn't part of its readiness. |
| `services/common` | The signer and the verifier. Limits for each server in place of one constant. TLS for clients. |
| `services/all-in-one` | It starts four services. |
| `shared/api`, `shared/client` | The types for friends and the visited library, view models for friends and for a visit |
| `web` | The room of a friend, the object for friends, the switches |
| `deploy` | The image, the database role, the Caddy file, the Compose file for two instances |

Tables in the `federation` database:

| Table | Holds |
|---|---|
| `instance` | The own domain |
| `peer` | Domain, pinned key, list of keys, endpoints, features, time of the last load and contact |
| `peer_rule` | Domain pattern, block or allow |
| `friendship` | ID, account, own user name, friend user name, friend domain (null for the own instance), display name, state, pause, confirmed key, times |
| `user_block` | Account, address |
| `friend_invite` | Hash of the code, account, expiry |
| `inbox` | Friend requests that the service accepted and didn't process yet |
| `outbox` | Friendship ID, message, next try, number of tries |

Two friends on one instance have two rows in `friendship`, one for each account. One transaction changes both.

Routes of the gateway. All need a session:

| Method and path | Use |
|---|---|
| `GET /friends` | Friends, sent and received requests |
| `POST /friends/requests` | Send a request to an address, or use an invite link |
| `POST /friends/requests/{id}/accept`, `POST /friends/requests/{id}/decline` | Answer a request |
| `DELETE /friends/{id}` | Cancel a request or remove a friend |
| `POST /friends/invites` | Make an invite link |
| `GET /friends/blocks`, `POST /friends/blocks`, `DELETE /friends/blocks/{address}` | Block list of the user |
| `GET /friends/{id}/library` | Visit |
| `GET /friends/{id}/items/{itemId}/cover` | Cover during a visit |
| `GET /library/sharing`, `PUT /library/sharing` | The switches |
| `PUT /library/items/{itemId}/hidden` | Hide one book |
| `/admin/federation/**` | Administrator only |

- The friend ID in these routes is a local ID. The browser doesn't get the `friendship_id`.
- New error codes: `NOT_FRIENDS` (404), `FRIEND_OFFLINE` (503), `FRIEND_INCOMPATIBLE` (409), `INVALID_ADDRESS` (400).

The room of a friend:

- The scene gets a `VisitedLibrary`, a type without any change action. So a read-only room is a property of the type and
  not of a flag that a component can forget.
- The visitor moves the shelves with the lever, takes a book from the shelf, opens it, and reads the library card. The
  book returns to its place (Q6).
- The card catalog, the duster, the stamp, and the "drag to a shelf" action are absent. The door leads home (Q7).
- A visitor doesn't leave a trace for the owner (Q8).

## Delivery plan

Each package ends with a review and a green CI run. Each one can be tested without the next one.

| ID | Work package | Depends on | Test |
|---|---|---|---|
| F1 | Contracts: the four files in `proto`, the internal `.proto` files of `federation` and `library`, the gateway types, the client interfaces with an in-memory implementation, `buf breaking` in CI. A trial of the raw message bytes and of TLS over Netty with the current kotlinx-rpc build. | Answers to the questions | The contract suites on the in-memory implementation |
| F2 | `services/common`: signer, verifier, nonces, limits, client with TLS and safe addresses | F1 | RFC vectors, changed requests, clock, second use |
| F3 | `library`: sharing settings, hidden books, `SharingService`, `FindAccount` | F1 | Hidden data is never in the answer |
| F4 | `federation`, part 1: friendships on one instance, block list, invites | F1 | All transitions, without a network |
| F5 | `federation`, part 2: document, pins, rotation, rules, inbox, outbox, remote friendships | F2, F4 | Two services in one process, lost and repeated messages |
| F6 | `federation`, part 3: shared library and covers, checks of foreign data | F3, F5 | 3,000 books, hostile answers, an end during a stream |
| F7 | `gateway` and the HTTP client: friends, visit, sharing, administrator routes, document | F1, then F4 to F6 for the integration | The contract suites on the real services |
| F8 | Web: the object for friends, requests, invites, block list, sharing switches | F1 (in-memory client) | A demo for the stakeholder |
| F9 | Web: the visit to a friend's room, offline and paused states | F8 | A demo with 2,000 books |
| F10 | Deployment: Compose file for two instances, Caddy, all-in-one image, setup guide, self-test, metrics | F7 | A smoke test in CI with two instances |
| F11 | Relay: service, names under a relay, TLS between instances, limits | F6 | A relay that changes bytes, a restart, a full limit |
| F12 | End-to-end tests with two browsers, a security review by a separate agent, compatibility tests of two releases | All | |

F3, F4, and F8 can run in parallel after F1. A first release without F11 is useful for instances with a public
address. The contract includes the relay from the start, so F11 changes no v1 message.

## Proposed changes in other documents

This work changes no other document. The coordinator can add these rows and sections.

New rows in the decision log:

| Decision | Reason |
|---|---|
| Friends on one instance and on two instances use the `federation` service. | One set of rules for all friendships. |
| `federation` has separate ports for the gateway and for other instances. This row adds to T-039. | A wrong proxy rule must not open the internal interface. |
| An instance publishes `/.well-known/art-library`. Peers pin the key, and accept a new key only with a signature of the old key or a confirmation of the user. | The domain or the key alone isn't a safe proof. |
| Requests have a signature with a fixed profile of RFC 9421. This row adds to T-017. | A standard with test vectors. It works behind a reverse proxy. |
| The path through a relay has TLS 1.3 between the two instances with the instance keys. This row adds to T-019. | The relay can't read or change data. |
| A name under a relay contains the ID of the first key. | The relay can't replace the key at the first contact. |
| Every instance operator can run the relay. It is a separate service. This row adds to T-019. | No instance has special rights. |
| The reader's instance stores no data of a friend's library. This row adds to T-018. | The end of a friendship takes effect at once. |
| A cover of a friend goes through the instance of the reader. | The friend's instance doesn't see the browser. |
| The owner's `library` service removes hidden data. | Hidden data never leaves the owner's instance. |
| Two releases that are at most 12 months apart are compatible. | The written form of a stable communication layer. |

The answers to the questions become product rows.

| Document | Sections |
|---|---|
| `architecture.md` | "Services", "Time limits", "HTTP API", "Modules", "Data", "Deployment". Replace "Federation (milestone 2)" with a link to this document. |
| `product.md` | "Friends", "World objects" |
| `roadmap.md` | A table with the work packages of milestone 2 |
| `tech-debt.md` | D-012 gets a higher priority: covers pass through home connections. D-014 is due in F10. |

## References

- [RFC 9421: HTTP Message Signatures][rfc9421]. Section 3.2.1 has the duties of an application, 7.2.1 the coverage, 7.2.2
  the second use, and 7.2.8 the content.
- [RFC 9530: Digest Fields][rfc9530]
- [gRPC over HTTP/2][grpc-http2]: the format of a message
- [RFC 7033: WebFinger][rfc7033]
- [Matrix server-server API][matrix-s2s]
- [Mastodon: security][mastodon-security], [authorized fetch and its limits][authorized-fetch],
  [a failed follow between two servers][authorized-fetch-loop],
  [link previews from each instance][mastodon-stampede], [CVE-2023-42451][mastodon-cve]
- [Syncthing relay protocol][syncthing-relay]
- [libp2p circuit relay v2][libp2p-relay] and [libp2p TLS][libp2p-tls], which also uses self-signed certificates with a
  proof of the host key
- [How Tailscale works][tailscale]: a relay that forwards only encrypted data
- [nginx gRPC module][nginx-grpc], [Traefik gRPC][traefik-grpc], [Caddy reverse_proxy][caddy-proxy]
- [Cloudflare gRPC][cf-grpc], [Cloudflare Tunnel gRPC][cf-tunnel]
- [gRPC keepalive][grpc-keepalive]
- [JDK security updates][jdk-eddsa]: EdDSA in TLS
- [buf breaking rules][buf-breaking]
- [Hetzner traffic][hetzner-traffic]

[rfc9421]: https://www.rfc-editor.org/rfc/rfc9421.html
[rfc9421-profile]: https://www.rfc-editor.org/rfc/rfc9421.html#section-3.2.1
[rfc9530]: https://www.rfc-editor.org/rfc/rfc9530.html
[rfc7033]: https://www.rfc-editor.org/rfc/rfc7033.html
[grpc-http2]: https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md
[grpc-keepalive]: https://grpc.io/docs/guides/keepalive/
[matrix-s2s]: https://spec.matrix.org/latest/server-server-api/
[mastodon-security]: https://docs.joinmastodon.org/spec/security/
[mastodon-cve]: https://scumjr.github.io/2023/11/07/usurping-mastodon-instances-cve-2023-42451
[mastodon-stampede]: https://gist.github.com/renchap/3ae0df45b7b4534f98a8055d91d52186
[authorized-fetch]: https://hub.sunny.garden/2023/06/28/what-does-authorized_fetch-actually-do
[authorized-fetch-loop]: https://www.github.com/bookwyrm-social/bookwyrm/issues/3280
[syncthing-relay]: https://docs.syncthing.net/specs/relay-v1.html
[libp2p-relay]: https://github.com/libp2p/specs/blob/master/relay/circuit-v2.md
[libp2p-tls]: https://github.com/libp2p/specs/blob/master/tls/tls.md
[tailscale]: https://tailscale.com/blog/how-tailscale-works
[nginx-grpc]: https://nginx.org/en/docs/http/ngx_http_grpc_module.html
[traefik-grpc]: https://doc.traefik.io/traefik/user-guides/grpc/
[caddy-proxy]: https://caddyserver.com/docs/caddyfile/directives/reverse_proxy
[cf-grpc]: https://developers.cloudflare.com/network/grpc-connections/
[cf-tunnel]: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/use-cases/grpc
[jdk-eddsa]: https://docs.oracle.com/en/java/javase/17/migrate/security-updates.html
[buf-breaking]: https://buf.build/docs/breaking/rules/
[hetzner-traffic]: https://docs.hetzner.com/robot/general/traffic/
