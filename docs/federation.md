# Friends and federation

This document is the design of milestone 2. It isn't implemented. The IDs in parentheses point to the
[decision log](DECISIONS.md). The product decisions for this design are P-009, P-010, P-012, and P-042 to P-053.

The draft contract is in [drafts/federation/v1](drafts/federation/v1). The draft for the optional relay is in
[drafts/relay/v1](drafts/relay/v1).

## Overview

- The new service `federation` owns the instance key, the friendships, and all contact with other instances.
- A user opens the room of a friend. The own instance asks the instance of the friend, and the friend's
  instance checks the friendship on each call (T-018).
- The browser of the visitor contacts only its own instance.
- Two friends on one instance use the same `federation` service without the network. So the friends feature also
  works when the federation with other instances is off.
- Each instance has its own domain (P-051). There is no central server, and the project runs no relay (P-050).

### Diagram 1: the instances

```mermaid
flowchart TB
  UA["User and browser"] -->|HTTPS| A["Self-hosted instance<br/>public address<br/>a.example"]
  UC["User and browser"] -->|HTTPS| C["Hosted cloud instance<br/>c.example"]
  UB["User and browser at home"] -->|"HTTPS, home network"| B["Self-hosted instance at home<br/>own domain b.example"]
  A <-->|signed gRPC over TLS| C
  A -->|signed gRPC over TLS| R["Own relay or tunnel<br/>of the self-hoster"]
  C -->|signed gRPC over TLS| R
  R -->|same TLS bytes, not opened| B
  A & B & C -->|HTTPS| S["Open Library<br/>Google Books"]
```

All instances are equal, also the cloud instance. There is no central server and no public relay.
Only calls to the home instance use its own relay or tunnel. Its calls to other instances go out directly.

### Diagram 2: inside one instance

```mermaid
flowchart TB
  I["Internet: browsers and other instances"] -->|"HTTPS 443"| P["Reverse proxy, ends TLS"]
  P -->|"HTTP 8480: web app, API, instance document"| G
  P -->|"gRPC 8484: only federation calls"| F
  subgraph inside["Internal network, not reachable from the internet"]
    G["gateway"]
    F["federation<br/>holds the instance key"]
    G -->|"gRPC 8483"| F
    G -->|"gRPC 8482"| L["library"]
    G -->|"gRPC 8481"| C["catalog"]
    F -->|"gRPC 8482"| L
    F -->|"gRPC 8481"| C
    F --> FD[("federation database")]
    L --> LD[("library database")]
    C --> CD[("catalog database")]
    C --> CF[("cover files")]
  end
```

The internet reaches only port 443 of the reverse proxy. Port 8484 trusts no caller and checks each signature.
The ports 8481, 8482, and 8483 trust their callers, so the proxy never sends traffic to them.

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
| Use | The key signs requests, key rotations, and calls to an own relay. | One key is simple to pin and to save. Each use signs a text with another fixed prefix, so a signature of one use is never valid for another one. |
| Library | The JDK (`Ed25519` in `java.security`) signs and verifies. | The project uses JDK 21. No new library is needed. |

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
| `DECLINED` | The user declined. The sender doesn't know it (P-046). | `CONFIRMING`, `ENDED` |
| `CONFIRMING` | The user accepted, and the other instance doesn't know it yet. | `ACTIVE`, `ENDED` |
| `ACTIVE` | Both users can visit. | `ENDED` |
| `ENDED` | Final. The record stays for 30 days, so a late message can't start the friendship again. | |

### Diagram 6: the states of a friendship

```mermaid
stateDiagram-v2
  [*] --> SENT: send a request
  [*] --> RECEIVED: get a request
  SENT --> ACTIVE: the other user accepted
  RECEIVED --> CONFIRMING: accept
  RECEIVED --> DECLINED: decline
  DECLINED --> CONFIRMING: change of mind
  CONFIRMING --> ACTIVE: the other instance knows it
  SENT --> ENDED: cancel or 30 days
  RECEIVED --> ENDED: block, cancel, or 30 days
  DECLINED --> ENDED: 30 days
  ACTIVE --> ENDED: remove or block
```

Each instance has its own record with one of these states. Only `ACTIVE` gives access.
`ENDED` is final. A new friendship starts with a new request.

### Diagram 3a: becoming friends by address

```mermaid
sequenceDiagram
  actor U as User on a.example
  participant A as Instance a.example
  participant B as Instance b.example
  actor V as User on b.example
  U->>A: Add kim@b.example
  Note over A: Stores SENT
  A->>B: RequestFriendship
  B-->>A: OK, the same answer in all cases
  A-->>U: Request sent
  alt The user exists and accepts
    Note over B: Stores RECEIVED
    V->>B: Accept the letter
    B->>A: ConfirmFriendship
    Note over A,B: Both store ACTIVE
    A-->>U: New card in the address book
  else Declined, blocked, or unknown address
    Note over A: Stays SENT, ends after 30 days
  end
```

The sender sees "sent" until the other user accepts. The app shows no reason when nothing happens (P-046).
The instance of the sender stores only the address, the state, and later the display name.

### Diagram 3b: becoming friends with an invite link

```mermaid
sequenceDiagram
  actor V as User on b.example
  participant B as Instance b.example
  participant A as Instance a.example
  actor U as User on a.example
  V->>B: Make an invite link
  Note over B: Stores the hash of the code for 7 days
  V-->>U: Sends the link outside the app
  U->>A: Paste the link into the own room
  Note over A: Stores SENT
  A->>B: RequestFriendship with the code
  Note over B: The code is valid. Deletes the code, stores the friendship
  B->>A: ConfirmFriendship
  Note over A,B: Both store ACTIVE
```

The link works one time (P-045). The person who made the link already agreed, so nobody has to accept.
A wrong or old code becomes a normal request, and the sender doesn't learn the difference.

### What each action does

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
| Visit | The library that the owner shows | The name of the visitor and the time. The app doesn't show them to the owner (P-049), and the log has no name. |
| Copy of a book to the own wishlist | The book | Nothing. The copy makes no call to the instance of the owner. |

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
| A relay or a tunnel | The same as a network observer | Users and content. [Certificates](#domain-and-certificate-behind-a-relay) has the condition. |

When an instance has one user, contact between two domains shows a probable friendship. Only an anonymity network can
hide this, and that is out of scope.

### What a friend can read

| Data | Default | Control of the owner |
|---|---|---|
| Shelves with their names and the order | Yes | None. This is the room. |
| Books on the shelves, in the order of the owner | Yes | Hide one book (P-044) |
| Status, custom statuses, format | Yes | Hide one book |
| Reads: ratings | Yes | One switch for the library (P-043) |
| Reads: dates | Yes | One switch for the library (P-043) |
| Reads: reviews | Yes | One switch for the library (P-043) |
| Wishlist cart | Yes | One switch for the library (P-042) |
| Metadata and cover of each visible book, also for a manual edition | Yes | Hide one book |
| Display name | Yes | None |
| Design of the room | In milestone 3 | |

A friend never gets these data: hidden books and their number, the time when a book was added, the revision of the
library, account IDs, sessions, the account that made a manual edition, and other friends.

- The `library` service of the owner applies the switches before the data leaves it. The instance of the reader
  gets no hidden data.
- The switches and the hidden books exist only on the instance of the owner. For the design of the filter, see
  [Hidden data](#hidden-data).
- The switches are the same for all friends. Rules for single friends need groups, and groups are a step to a
  social network.
- When the owner hides the dates, the reads keep their order.

## Discovery and trust

Both instances need a domain and a document, also the one that only visits. The receiver of a request needs the
document of the caller to check the signature.

### Finding an instance

For `kim@b.example`, the instance gets one document:

```
GET https://b.example/.well-known/art-library
```

The document has the keys and the host of the interface:

```json
{
  "version": 1,
  "domain": "b.example",
  "keys": [
    { "public_key": "<base64url, 32 bytes>" },
    { "public_key": "<base64url, 32 bytes>", "signature": "<base64url, 64 bytes, by the key before it>" }
  ],
  "endpoints": [
    { "host": "books.b.example", "port": 443 }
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
| The caller tries the endpoints in order | An instance can have a second address, for example during a move. |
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
| Any other list of keys | The key changed without proof. All friendships with the domain pause (P-053). |

- After a pause, each user sees "The library of this friend has a new lock" and confirms or ends the
  friendship (P-053). The confirmation of one user applies only to the friendships of this user.
- A pause protects against a new owner of an expired domain. The new owner has the domain, but not the old key.
- The instance needs both proofs. The certificate alone trusts each new owner of a domain. The pin alone fails when
  an administrator loses the key.
- The pin protects the requests, because each request has a signature. It doesn't protect an answer: the proof for an
  answer is the certificate of the endpoint. So the control over certificates matters, see
  [Certificates](#domain-and-certificate-behind-a-relay).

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

### Rules of the administrator

| Mode | Contact with other instances |
|---|---|
| `off` | None. The document returns 404. Friends on the own instance work. |
| `open` (default when a domain is set) | All instances except the blocked ones |
| `allowlist` | Only the listed instances |

- An entry is a domain, or a domain with all names under it (`*.example`).
- The administrator can turn off federation for one account (P-052). Then the friendships of this account with other
  instances pause, new requests are dropped with the usual answer, and the user can't send a request to another
  instance. Friends on the own instance still work.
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
| Client certificate | None. The reverse proxy ends TLS, so a client certificate doesn't reach the service. |
| Proof of the caller | The signature of the request |
| Proof of the receiver | The TLS certificate of the endpoint |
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
| nginx | Yes | `http2 on` and `grpc_pass`. The default limit of 60 seconds between two messages ([documentation][nginx-grpc]) is enough, because no call waits longer. |
| Traefik | Yes | The scheme `h2c` for the service ([documentation][traefik-grpc]) |
| Cloudflare proxy | Yes, on port 443 with the gRPC switch ([documentation][cf-grpc]) | Cloudflare can read and change the data. |
| Cloudflare Tunnel | No. A public host name [doesn't support gRPC][cf-tunnel]. | See [Reachable endpoint](#a-reachable-endpoint) for other ways. The document can stay behind the tunnel. |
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
  complete before the call starts, because each call in this package has one request message.
- The signer hashes the bytes that it sends, and the verifier hashes the bytes that it got. No side serializes the
  message again. Protobuf has no unique encoding.
- The only exception is `Accept` between a home instance and its own relay. It has a request stream and no digest. The
  verifier selects this second list by the path and never by the content of the request.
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
the raw bytes of the message. The providers of T-033 can add grpc-java interceptors, but it isn't proven that build 191
of kotlinx-rpc gives them the unchanged bytes. F1 tests this first. The tests use the vector B.2.6 from the RFC.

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

## A reachable endpoint

An instance needs a domain that its administrator owns (P-051), and other instances must reach port 443 of its endpoint.
There are three ways. Federation works the same with each one, and the other instances don't see a difference.

| Way | Needs | Good for |
|---|---|---|
| 1. A public address | A port forward of 443 in the home router, or a server with a public address | Most self-hosters. Use it when it is possible. |
| 2. A tunnel product | An account at the product, or a small rented server | Homes without a public IPv4 address, or a router that nobody can configure |
| 3. The own relay of this project (optional) | A small rented server | The same case as 2, for users who want only software of this project |

The project runs no public relay (P-050).

### Way 1: a public address

- The DNS record of the domain has the address of the home. A dynamic DNS client updates it when the address changes.
- The router sends port 443 to the reverse proxy. The proxy gets the certificate without more settings.
- Many providers share one IPv4 address between customers (CGNAT). Then a port forward doesn't work. An IPv6 address
  can work, but only for friends whose instance has IPv6 too.

### Way 2: a tunnel

A tunnel must carry HTTP/2 to the reverse proxy without a change, or carry the TLS bytes. This table comes from the
documentation of the products. This project didn't test them.

| Product | Works | Who can read the traffic |
|---|---|---|
| Rented server with WireGuard and a TCP forward of port 443 | Yes. The server forwards bytes. | Only the home |
| [frp][frp] with a proxy of the type `https` or `tcp` on a rented server | Yes. It forwards by the domain or by the port. | Only the home, when the local service ends TLS |
| [Tailscale Funnel][ts-funnel] with [`--tcp=443`][ts-funnel-cli] | Probably. The name is always under `ts.net`, so it is only the `host` in the document. The document is on a static web host of the own domain. The bandwidth has a limit. | Only the home |
| [ngrok TLS endpoint][ngrok-tls] without termination | Probably, with an own domain on a paid plan | Only the home |
| [ngrok HTTP endpoint][ngrok-grpc] with `--app-protocol=http2` | Yes | ngrok too |
| Cloudflare Tunnel with a public host name | [No gRPC][cf-tunnel] | |
| A tunnel that speaks only HTTP/1.1 to the home | No | |

### Way 3: the own relay

`services/relay` is a small program for a rented server. A self-hoster runs it for the own home, or for friends who trust
the self-hoster. No other part of the project needs it, and it is the last work package.

- The DNS record of the domain has the address of the relay.
- The home instance connects out to the relay and waits. The home router needs no change.
- The relay reads the domain from the first bytes of a TLS connection (SNI), and forwards all bytes to the home.
- The reverse proxy at home ends TLS. The relay has no certificate for the domain.
- For other instances, this is a normal HTTPS server. They need no code for a relay, and the contract
  `artlibrary.federation.v1` doesn't mention it.
- The relay carries all HTTPS traffic of the domain. So it also makes the web app reachable from the internet, as a port
  forward does.

### Diagram 5: a request through an own relay

```mermaid
sequenceDiagram
  participant A as Instance a.example
  participant R as Own relay, port 443
  participant P as Reverse proxy at home
  participant F as federation at home
  F->>R: Listen, outbound, stays open
  A->>R: TLS connection for b.example
  Note over R: Sees: b.example, IP addresses, time, size
  R-->>F: A connection waits
  F->>R: Accept, outbound
  R->>P: The same bytes, through federation
  Note over A,P: TLS from end to end
  A->>P: Signed gRPC request inside TLS
  Note over R: Can't see: users, books, reviews, the request
  P->>F: Request after TLS
  F-->>A: Answer inside the same TLS connection
```

The relay forwards closed envelopes. It sees which domain gets a connection, but not what is inside.
The certificate and its private key stay at home.

### The tunnel between the home and the relay

| Topic | Decision |
|---|---|
| Contract | [`artlibrary.relay.v1`](drafts/relay/v1/relay.proto), gRPC over TLS on port 7443 |
| Proof of the relay | A self-signed Ed25519 certificate. The home instance has the key ID of the relay in its configuration. |
| Proof of the home | The signature of the instance key. The relay has a list of domains with their key IDs in its configuration. |
| State | None. The relay has no database. |
| Safety limits | 200 open connections for one domain, and 5 minutes without data |
| Address of the client | The relay sends it, and `federation` gives it to the local proxy with the PROXY protocol. [Caddy][caddy-options] supports it. |
| Lost connection | The home connects again after 1 second, then with longer pauses of up to 2 minutes, with a random part |

- The relay has no accounts, no tokens, and no traffic limits. The operator knows each home instance in the list.
- A test on JDK 21 confirmed TLS 1.3 with a pinned Ed25519 certificate. The test used JSSE sockets, not the Netty transport
  of gRPC. The work package of the relay tests Netty first.
- When the relay is down, friends can't visit the home, and messages wait in the outbox of the friends. The home
  can still use the web app in its own network and visit friends whose instance has the document in its cache.

### Domain and certificate behind a relay

| Question | Answer |
|---|---|
| Where does DNS point? | The domain points to the relay or to the tunnel. |
| Who serves the document? | The gateway at home, through the relay. Or a static web host, when the main domain is a website: then only the `host` in the document, for example `books.b.example`, points to the relay. |
| Who has the certificate? | The reverse proxy at home |
| How does the proxy get it? | With ACME, see the next table |

| ACME challenge | Behind a relay | Effort for the self-hoster |
|---|---|---|
| TLS-ALPN-01 | Works, because the challenge is a TLS connection on port 443, and the relay forwards it | None. Caddy uses it [by default][caddy-https]. **This is the recommended way.** |
| HTTP-01 | Doesn't work. The relay doesn't forward port 80. | |
| DNS-01 | Works without any connection to the home | A Caddy build with the plugin of the DNS provider, and an API token at home. Let's Encrypt [names the token as a risk][le-challenges]. Use it only when port 443 has a problem. |

The weak point is the certificate authority. DNS points to the relay, so the operator of the relay can ask for a
certificate of the domain and answer the challenge. With it, the relay can open the connections and read and change
visits. The same is true for a tunnel product.

- For the own relay on an own server, this is no new risk.
- For a relay of a friend and for a tunnel product, a CAA record in DNS prevents it. It allows only the ACME account of the
  home. Let's Encrypt [supports it][le-caa]:

  ```
  b.example. CAA 0 issue "letsencrypt.org;accounturi=https://acme-v02.api.letsencrypt.org/acme/acct/<account>"
  ```

  The record also applies to the names under the domain. It allows only Let's Encrypt, so the proxy can't use another
  certificate authority as a fallback.

- So the statement "a relay can't read or change data" is true for each relay that doesn't get a false certificate,
  and the CAA record stops it from getting one. The public log of certificates shows an attempt.

| Automated by the project | Documented in the setup guide |
|---|---|
| The Caddy file with both routes, TLS-ALPN-01, and the PROXY protocol | Buy a domain and set the DNS record |
| The connection to the relay, and the new connection after a failure | Port forward, or the setup of a tunnel product |
| A self-test: DNS, document, certificate, HTTP/2, and one signed call from outside | The CAA record. The self-test shows the exact text when it finds none. |
| The Compose file of the relay | Rent a server and update it |

"From outside" needs help: many routers don't connect a public address from inside. The self-test tries the own public
address, and otherwise shows a command for a computer outside. A visit from a friend is the final test.

### Rejected

| Alternative | Reason |
|---|---|
| A public relay of the project | P-050 |
| Names under the domain of a relay | P-051 |
| A relay that the calling instance must know | Each instance needs code for it, and federation depends on the relay. With SNI, only the two sides of the tunnel need code. |
| A relay that reads and forwards requests | It can read each library. |
| A second TLS connection between the instances with the instance keys | It works only when each caller knows the relay. The certificate of the own domain gives the same protection with the CAA record. |
| TURN, hole punching | They are made for media and UDP. A small amount of data doesn't need a direct path. |

## Reading the library of a friend

### Diagram 4a: a visit

```mermaid
sequenceDiagram
  actor U as Visitor
  participant A as Visitor's instance
  participant B as Owner's instance
  U->>A: Go through the door to a friend
  A->>B: ReadSharedLibrary, signed
  Note over B: Checks the signature and the friendship
  Note over B: Removes hidden books, applies the switches for ratings, dates, reviews, wishlist
  loop Each message of the stream
    Note over B: Checks the friendship again
    B-->>A: Shelves and books
  end
  Note over A: Checks the values, stores nothing
  A-->>U: The room, read-only
  U->>A: Open a book
  A->>B: ReadSharedCover
  B-->>A: Cover of a visible book
  A-->>U: Cover, 15 minutes in the browser
```

The library stays on the instance of the owner, and each visit asks for it again.
The browser of the visitor never contacts the instance of the owner, so the owner's side doesn't see its address.

### Diagram 4b: copy a book to my wishlist

```mermaid
sequenceDiagram
  actor U as Visitor
  participant A as Visitor's instance
  participant S as Open Library or Google Books
  participant B as Owner's instance
  U->>A: Put a copy on my cart
  alt The book has a public source or an ISBN
    A->>S: Get the edition and its cover
    S-->>A: Edition
  else The owner typed the book
    Note over A: Creates an own edition from the text, without the cover
  end
  Note over A: Adds the edition to the own wishlist
  A-->>U: The copy lies on my cart
  Note over B: Gets no call, changes nothing
```

The copy is a new book of the visitor (P-047). It has no rating, review, or status of the friend.
A private cover photo stays with the owner.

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

### Hidden data

The rules P-042, P-043, and P-044 apply before the data leaves the instance of the owner. The filter is in the
`library` service of the owner:

1. `library` reads the library of the owner in one transaction.
2. It removes the hidden items from the shelves, the cart, and the list of items.
3. It removes the ratings, the dates, the reviews, and the cart when their switch is off.
4. It keeps only the custom statuses that a visible item has.
5. It returns the type `SharedLibrary`. This type has no field for "hidden", a stored position, or a revision. So
   `federation` can't send these data by mistake.

**Positions.** The answer has no position numbers. A shelf is a list of visible items, and the index in the list is the
position. The owner has books at the positions 0, 1, 2, 3, and the book at 1 is hidden: the visitor gets three
books at 0, 1, 2. The app of the visitor computes the boards of a shelf from these books. The number of boards that the
owner has isn't in the answer.

| Possible leak | Rule |
|---|---|
| Number of items | `item_count` is the number of visible items. |
| Gap, position, size of a shelf | Only the list of visible items. No stored position and no number of boards. |
| Shelf with only hidden items | The same as an empty shelf. Its name is visible, and the settings text says so. |
| Revision | Not in the answer. `version` is a hash of the visible data, so a change of a hidden book doesn't change it. |
| Custom status that only a hidden item has | Not in the answer |
| Edition or cover of a hidden item | The edition is only inside a visible item. The cover returns the same `NOT_FOUND` as an unknown item. |
| Error for a library that is too large | The limit counts only the visible data. |
| Order of the items in the batches | The order of the visible lists, not the order in the database |
| Time when an item was added | Not in the answer |

What stays visible:

- A friend who saw a book before the owner hid it can notice that it is gone.
- With the dates off, the order of the reads and their number stay visible.
- With the ratings or the reviews off, a missing value looks the same as a read without one.

A test reads one library two times: first with some hidden items, then after these items are deleted. The two answers
must be equal byte for byte. This test is a condition for the release.

### Covers

A cover goes through the instance of the reader. The browser never contacts another instance:

- The friend's instance doesn't get the IP address or the cookies of the visitor.
- The page policy stays "images only from the gateway".

Steps:

1. The browser calls `GET /api/v1/friends/{friendId}/items/{itemId}/cover` with a `size`, as for the own covers.
2. When the own catalog has a cover with the hash of the large image, the gateway uses it. Two instances with the same
   release and the same source image have the same bytes.
3. Otherwise `federation` calls `ReadSharedCover`. The friend's instance checks the friendship and the visibility of
   the item.
4. `federation` compares the SHA-256 hash, the JPEG signature, and the size in the JPEG header (at most 2,000 × 2,000)
   before it sends the first byte to the browser.

The room draws the spines from `dominant_colors`. So a visit loads a cover only when the visitor looks at a book, and not
2,000 covers. The scene asks for the `small` or `medium` size when this is enough, so a home connection carries less data.

A signed address for the browser is rejected: it shows the visitor to the friend's instance, and it works for everyone who
has the address.

### Copy to the own wishlist

A visitor can put a copy of a visible book on the own cart (P-047). The app already has the data of the edition from the
visit. So the copy uses only the existing routes of the own instance, and the contract needs no new call:

| The friend's edition has | Steps on the own instance |
|---|---|
| A key of Open Library or Google Books | `POST /books/import` with the key, then `POST /library/items` for the cart |
| A key, but the own instance doesn't have this source or doesn't find the key, and an ISBN | `GET /books/lookup` with the ISBN, then the cart |
| No key (a manual edition), and an ISBN | `GET /books/lookup`. The result counts only when its title is equal without case and punctuation. Otherwise the text copy. |
| Nothing that a public source knows | The text copy: `POST /books/manual` with the typed text, then the cart |

- The own catalog gets the edition and the cover from the public source, not from the friend.
- The item is new. The status, the format, the reads, and the reviews of the friend aren't in the copy.
- The visitor's instance makes no call to the owner's instance for the copy. So the owner's instance stores nothing
  and doesn't learn about it.
- The copy stays after the friendship ends, because it is data of the visitor. This is the only data that stays.

The text copy of a manual edition:

| Part | Copied | Consequence for the privacy |
|---|---|---|
| Title, subtitle, authors, publisher, date, pages, language, size, ISBN | Yes, into a new manual edition that belongs to the visitor | The visitor could type the same text. The owner sees a note next to the switch for hidden books: "A friend can copy the text of a book that you show". |
| Cover | No | The cover can be a private photo. A copy would stay after the end of the friendship, and the owner couldn't remove it. The book gets a generated look, and the visitor can upload a cover. |
| The name of the owner or a link to the original | No | A book on the cart never shows who has it. |

A manual edition of the friend is visible only as part of a visible item. The answer has no ID of the edition and no
creator.

Failures:

| Case | Result |
|---|---|
| The visitor has the edition already | Nothing changes. The cart sign shows "You have this book". |
| The visitor has a manual edition with the same title, authors, and ISBN | The same. The app compares before it creates one, so a second copy doesn't make a second book. |
| The public source isn't available | Nothing changes, and the sign shows "Try again later". The app doesn't make a text copy, because the real edition would be a second book later. |
| The edition exists, but the step for the cart fails | The app keeps the ID of the edition and repeats only this step after a reload of the own library. "Already in the library" then counts as a success. An edition without an item stays in the catalog, as today for adding a book. |
| The friendship ends during the copy | The copy finishes, because it doesn't need the friend. |

### Caching

| Data | Reader's instance | Reader's browser |
|---|---|---|
| Library | Never stored. In memory only during the request. | In memory while the room is open. `Cache-Control: no-store`. |
| Cover | Never stored | `private, max-age=900`, or 60 seconds for a fallback size |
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
> - A friendship survives an update, a restart, a new IP address, a new endpoint, a new tunnel or relay, and a key
>   rotation.
> - A friendship doesn't survive a new domain. A lost key needs a confirmation from each friend.
> - An instance that is offline for up to 30 days loses no friendship message.
> - The hosted instance uses the same contract, the same limits, and the same rules as your instance.

## Threats

| Threat | Mitigation | What remains |
|---|---|---|
| **Malicious instance** asks for foreign data | Each read needs an active friendship with this instance. The covers go by item. | It can act as each of its own users and store what they can see. |
| Malicious instance sends hostile data | Limits, checks of each value, the hash of each cover, text only | A book list with false data. It is the library of that instance. |
| Malicious instance selects internal addresses (SSRF) | Port 443 or a valid port in the document, no redirects, no private, local, or link addresses. The connection uses the checked IP address and doesn't ask DNS again. | Requests to public addresses |
| **Malicious user on an honest instance** | The limit of 20 requests in 1 day, the block list, no text in a request. The administrator can stop federation for one account (P-052). | A display name with an insult. The app always shows the address too. |
| **Network attacker** | TLS, the signature, the nonce, the destination | The two domains and the time |
| Attacker with control of DNS or a false certificate | The pin: the attacker can't send requests for the instance. The CAA record: no false certificate. | At the first contact, and for the answers of a visit, a false certificate is enough. Friends can compare the key ID in the settings drawer. |
| TLS proxy of a third party | None. It is part of the instance for this design. | It can read and change the traffic. A tunnel that carries TLS bytes avoids it. |
| **Compromised relay or tunnel** | TLS ends at home, and the CAA record | Refused service, and data about contacts. Without the CAA record, the relay can get a certificate and read visits. |
| Friend copies a manual edition | Only the text, never the cover | The text stays with the friend. |
| **Compromised instance key** | Rotation, and the domain as a second proof | Requests of the thief until the peers know the new key, at most 24 hours |
| Compromised server | None | The attacker has everything that the instance has. |
| **New owner of a domain** | The key pin pauses the friendships | New friendships are possible with the new owner. The app shows "New lock" for a known address. |
| **Spam friend requests** | Limits for instance and user, no free text, block, the allowlist mode, one quiet place in the room without a sound | A stranger with many domains can send single requests. |
| **Enumeration of users** | The same answer before the lookup, no user in the document, no WebFinger | A user sees the acceptance of a request |
| **Denial of service** | Cheap checks first, limits, few streams at the same time, separate ports and separate thread pools for own users and for other instances | A large attack on the network of a home server. An own relay or a proxy hides its address. |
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
| `FEDERATION_PUBLIC_ENDPOINT` | `<FEDERATION_DOMAIN>:443` | federation |
| `FEDERATION_KEY_FILE` | `./data/federation/instance.key` | federation |
| `FEDERATION_TRUSTED_PROXIES` | None. A list of networks. | federation |
| `FEDERATION_ALLOW_PRIVATE_ADDRESSES` | `false`. For tests and for a private network. | federation |
| `FEDERATION_CA_FILE` | None. One more certificate authority for tests and private networks. | federation |
| `FEDERATION_GRPC_HOST`, `FEDERATION_GRPC_PORT` | `127.0.0.1`, `8483` | federation |
| `FEDERATION_EXTERNAL_HOST`, `FEDERATION_EXTERNAL_PORT` | `127.0.0.1`, `8484` | federation |
| `FEDERATION_DB_URL`, `FEDERATION_DB_USER`, `FEDERATION_DB_PASSWORD` | As for the other services | federation |
| `FEDERATION_ADDRESS` | `127.0.0.1:8483` | gateway |

Only with an own relay:

| Variable | Default | Used by |
|---|---|---|
| `FEDERATION_RELAY` | None. `host:port#<key ID of the relay>` | federation |
| `FEDERATION_RELAY_FORWARD_TO` | None. The local reverse proxy, for example `caddy:443`. | federation |
| `RELAY_INSTANCES` | None, required. A list of `domain#<key ID>`. A domain can have two entries during a rotation. | relay |
| `RELAY_KEY_FILE` | `./data/relay/relay.key` | relay |
| `RELAY_PUBLIC_PORT`, `RELAY_TUNNEL_PORT` | `443`, `7443` | relay |

The block list and the allowlist are in the database. The administrator changes them in the settings drawer without a
restart.

### What the administrator sees

- The own address, the key ID, and a copy button for the document.
- A self-test: DNS, the document, the certificate, HTTP/2, the clock, and the CAA record.
- For each known instance: the domain, the last contact, the last error, and the state of the key. The list has no user
  names and no number of friendships, because the administrator doesn't see the friends of an account (P-052).
- The accounts, each with a switch for federation.
- The block list, the allowlist, and the rotation of the key.

### Logs and metrics

| Metric | Labels |
|---|---|
| Calls between instances: number and time | Direction, call, status, reason |
| Rejected signatures | Reason |
| Outgoing messages: waiting, and the age of the oldest | |
| Friendships | State |
| Own relay: connected or not, open connections | |
| Loads of documents | Result |

- A domain isn't a label, because a stranger can create any number of them. The domain is in the log line.
- A log line has the domain, the call, the status, and the trace ID. It doesn't have user names, friendship IDs,
  titles, or signatures.
- A trace ends at the border of the instance. The service doesn't send `traceparent` to another instance and ignores a
  received one.

### Health

- The service is ready when it reaches its database.
- An offline peer or tunnel doesn't change the readiness. A restart doesn't repair them.
- The gateway stays ready when `federation` isn't available. The own library works, and only the friends routes
  return 503.

### Test with two local instances

`deploy/compose.federation.yaml` starts:

| Container | Role |
|---|---|
| `postgres` | One server with the databases of both instances |
| `a`, `b` | Two all-in-one instances with the domains `a.test` and `b.test` |
| `caddy` | TLS for both domains with its internal certificate authority. It has both names on the Compose network. |

- Both instances have `FEDERATION_ALLOW_PRIVATE_ADDRESSES=true` and the certificate of Caddy in `FEDERATION_CA_FILE`.
- The published web ports are `127.0.0.1:8490` and `127.0.0.1:8491`. A cookie doesn't depend on the port, so use two
  browser profiles, or `localhost` for one instance and `127.0.0.1` for the other one.
- A test in `services/all-in-one` starts two instances in one process with a fake document source. It needs no Docker.

## Changes in the existing services

| Part | Change |
|---|---|
| `federation` (new) | All of this document except the relay. Database `federation`. |
| `relay` (new, optional) | The own relay. An instance doesn't need it, so the all-in-one image doesn't have it. |
| `library` | `AccountService.FindAccount` by user name, for `federation` only. `AccountService.ListAccounts` for the administrator. New `SharingService`: `GetSharedLibrary`, `GetSharedItem`, `GetSharingSettings`, `UpdateSharingSettings`. `LibraryService.SetItemHidden`, which returns a `LibraryChange`. `Item.hidden`. |
| `catalog` | None. `GetEditions` and `ReadCover` are enough. |
| `gateway` | The routes below, the document, and the administrator routes. `federation` isn't part of its readiness. |
| `services/common` | The signer and the verifier. Limits for each server in place of one constant. TLS for clients, with the check of the address. |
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
| `account_rule` | Accounts with federation turned off |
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

The copy to the own wishlist has no new route.

### The door and the visit

The objects are the door with the mail slot and the address book (P-048):

| Function | Object | Action |
|---|---|---|
| Friend requests | Letters on the floor under the mail slot | Open a letter. Accept or decline it. No number, no sound, no e-mail. |
| Friends | Address book next to the door, one card for each friend | Take a card to visit, remove, or block. A sent request is a card in pencil. |
| Add a friend | Empty card in the address book | Type an address, or paste an invite link. A second action makes an invite link. |
| Visit | Door | The door opens, and the camera moves through it into the room of the friend. |
| Go home | The same door, seen from the room of the friend | The camera moves back through the door. |
| Copy to the own wishlist | The own cart, which waits in the open door | Drag a book to the cart. A copy lands on the cart, and the book returns to its shelf. |

- The scene gets a `VisitedLibrary`, a type without any change action. So a read-only room is a property of the type and
  not of a flag that a component can forget. The own library store stays open for the own cart.
- The camera move covers the time of the load (P-038, P-041). When the friend's instance doesn't answer, the door
  stays closed and has a note with the reason. When the load fails after the door opened, the camera returns.
- The visitor moves the shelves with the lever, takes a book, opens it, and reads the library card.
- The card catalog, the duster, the stamp, and the drag to a shelf are absent in the room of a friend.
- When the friendship ends during a visit, the camera returns home, and the card is gone from the address book.
- The switches for ratings, dates, reviews, and wishlist are in the desk drawer. The switch for a hidden book is on the
  open book.

## Delivery plan

Each package ends with a review and a green CI run. Each one can be tested without the next one. The names have an `F`,
so they differ from the maintenance rounds `M1` and `M2`.

| ID | Work package | Depends on | Parallel with | Test |
|---|---|---|---|---|
| F1 | Contracts: the three files of `artlibrary.federation.v1` in `proto`, the internal `.proto` files, the gateway types, the client interfaces with an in-memory implementation, `buf breaking` in CI. It starts with a trial: the unchanged bytes of a message in an interceptor, and a client with TLS and a checked address, both with the current kotlinx-rpc build. | | | The contract suites on the in-memory implementation |
| F2 | `services/common`: signer, verifier, nonces, limits, TLS client with safe addresses | F1 | F3, F4, F5 | RFC vectors, changed requests, clock, second use |
| F3 | `library`: the switches, hidden books, the filter, `FindAccount` | F1 | F2, F4, F5 | The byte comparison in [Hidden data](#hidden-data) |
| F4 | `federation`: friendships on one instance, block list, invite links | F1 | F2, F3, F5 | All transitions, without a network |
| F5 | Web: the door, the mail slot, the address book, the switches, on the in-memory client | F1 | F2, F3, F4 | A demo for the stakeholder |
| F6 | `gateway` and the HTTP client: friends, sharing, visit and covers on one instance | F3, F4 | F2, F7, F8 | The contract suites on the real services |
| F7 | Web: the visit through the door, the read-only room, the copy to the own wishlist | F5 | F2, F6, F8 | A demo with 2,000 books |
| F8 | `federation`: document, pins, rotation, administrator rules, inbox, outbox, remote friendships | F2, F4 | F6, F7 | Two services in one process, lost and repeated messages |
| F9 | `federation`: shared library and covers of another instance, checks of foreign data. The document and the administrator routes in the gateway. | F6, F8 | F7 | 3,000 books, hostile answers, an end during a stream |
| F10 | Deployment: Compose file for two instances, Caddy file, all-in-one image, guide for way 1 and way 2, self-test, metrics | F9 | F11 | A smoke test in CI with two instances |
| F11 | End-to-end tests with two browsers, a security review by a separate agent, compatibility tests of two releases | F7, F9 | F10 | |
| F12 | Optional: the own relay (way 3) with its Compose file and guide | F10 | | A home instance without an open port, a restart, a TLS-ALPN-01 challenge |

- After F1, four packages can run at the same time: F2, F3, F4, and F5.
- After F6 and F7, friends on one instance work. This is a possible first release.
- After F11, the milestone is complete. Nothing depends on F12. A self-hoster without F12 uses way 1 or way 2.
- Before F12, compare its value with a guide for WireGuard or frp, which do the same work today.

## Proposed changes in other documents

This work changes no other document. The coordinator can add these rows and sections.

New rows in the decision log:

| Decision | Reason |
|---|---|
| Friends on one instance and on two instances use the `federation` service. | One set of rules for all friendships. |
| `federation` has separate ports for the gateway and for other instances. This row adds to T-039. | A wrong proxy rule must not open the internal interface. |
| An instance publishes `/.well-known/art-library`. Peers pin the key, and accept a new key only with a signature of the old key or a confirmation of the user. | The domain or the key alone isn't a safe proof. |
| Requests have a signature with a fixed profile of RFC 9421. This row adds to T-017. | A standard with test vectors. It works behind a reverse proxy. |
| The cloud cluster has no relay. The optional relay of a self-hoster forwards TLS bytes by the domain name, and other instances don't know it. This row replaces the relay part of T-019. | P-050. Federation doesn't depend on the relay, and TLS ends at home. |
| A copy to the own wishlist uses the public source or the typed text, never the cover of a manual edition. | A private photo must not stay with a friend after the end of the friendship. |
| The reader's instance stores no data of a friend's library. This row adds to T-018. | The end of a friendship takes effect at once. |
| A cover of a friend goes through the instance of the reader. | The friend's instance doesn't see the browser. |
| The owner's `library` service removes hidden data. The answer has no positions, no revision, and no number of hidden items. | P-044. Hidden data never leaves the owner's instance. |
| Two releases that are at most 12 months apart are compatible. | The written form of a stable communication layer. |

| Document | Sections |
|---|---|
| `architecture.md` | "Services", "Time limits", "HTTP API", "Modules", "Data", "Deployment". Replace "Federation (milestone 2)" with a link to this document. |
| `product.md` | "Friends", "World objects": the door, the mail slot, the address book |
| `roadmap.md` | A table with the work packages of milestone 2. Remove "relay" from the content of milestone 2, or mark it as optional. |
| `tech-debt.md` | D-014 is due in F10. |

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
- Relays that forward only encrypted data: [Syncthing][syncthing-relay], [Tailscale][tailscale],
  [libp2p circuit relay v2][libp2p-relay], and an IETF draft for [TLS forwarding by SNI][snif], which is the model of the
  own relay
- Tunnels: [frp][frp], [Tailscale Funnel][ts-funnel] and [its command line][ts-funnel-cli],
  [ngrok TLS endpoints][ngrok-tls], [ngrok gRPC][ngrok-grpc]
- Certificates: [challenge types][le-challenges], [CAA records][le-caa], [Caddy automatic HTTPS][caddy-https],
  [Caddy options][caddy-options]
- [nginx gRPC module][nginx-grpc], [Traefik gRPC][traefik-grpc], [Caddy reverse_proxy][caddy-proxy]
- [Cloudflare gRPC][cf-grpc], [Cloudflare Tunnel gRPC][cf-tunnel]
- [gRPC keepalive][grpc-keepalive]
- [JDK security updates][jdk-eddsa]: EdDSA in TLS
- [buf breaking rules][buf-breaking]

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
[snif]: https://datatracker.ietf.org/doc/html/draft-zubov-snif-05
[frp]: https://github.com/fatedier/frp
[ts-funnel]: https://tailscale.com/docs/features/tailscale-funnel
[ts-funnel-cli]: https://tailscale.com/docs/reference/tailscale-cli/funnel
[ngrok-tls]: https://ngrok.com/docs/universal-gateway/tls/
[ngrok-grpc]: https://ngrok.com/docs/using-ngrok-with/gRPC
[le-challenges]: https://letsencrypt.org/docs/challenge-types/
[le-caa]: https://letsencrypt.org/docs/caa/
[caddy-https]: https://caddyserver.com/docs/automatic-https
[caddy-options]: https://caddyserver.com/docs/caddyfile/options
[tailscale]: https://tailscale.com/blog/how-tailscale-works
[nginx-grpc]: https://nginx.org/en/docs/http/ngx_http_grpc_module.html
[traefik-grpc]: https://doc.traefik.io/traefik/user-guides/grpc/
[caddy-proxy]: https://caddyserver.com/docs/caddyfile/directives/reverse_proxy
[cf-grpc]: https://developers.cloudflare.com/network/grpc-connections/
[cf-tunnel]: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/use-cases/grpc
[jdk-eddsa]: https://docs.oracle.com/en/java/javase/17/migrate/security-updates.html
[buf-breaking]: https://buf.build/docs/breaking/rules/
