# Friends and federation

This document is the design of milestone 2. The stakeholder approved it (P-055). [Notes for
implementation](#notes-for-implementation) says which parts the services have. The IDs in parentheses point to the
[decision log](DECISIONS.md). The product decisions for this design are P-009, P-010, P-012, and P-042 to P-055.

| Contract | Between |
|---|---|
| [artlibrary.federation.v1](../proto/src/main/proto/artlibrary/federation/v1) | Two instances |
| [artlibrary.friends.v1](../proto/src/main/proto/artlibrary/friends/v1) | The gateway and the `federation` service of one instance |
| [SharingService](../proto/src/main/proto/artlibrary/library/v1/sharing.proto) in `artlibrary.library.v1` | The gateway or `federation`, and the `library` service |
| [HTTP API](architecture.md#friends-and-visits) | The browser and the gateway |

The internal package has another name than "federation" on purpose. The reverse proxy selects the calls of other instances by
the path `/artlibrary.federation.v1.`, so a path rule for them can never match an internal call.

## Overview

- The new service `federation` owns the instance key, the friendships, and all contact with other instances.
- A user opens the room of a friend. The own instance asks the instance of the friend, and the friend's
  instance checks the friendship on each call (T-018).
- The browser of the visitor contacts only its own instance.
- Two friends on one instance use the same `federation` service without the network. So the friends feature also
  works when the federation with other instances is off.
- Each instance has its own domain (P-051). There is no central server, and the project has no relay (P-054).

### Diagram 1: the instances

```mermaid
flowchart TB
  UA["User and browser"] -->|HTTPS| A["Self-hosted instance<br/>public address<br/>a.example"]
  UC["User and browser"] -->|HTTPS| C["Hosted cloud instance<br/>c.example"]
  UB["User and browser at home"] -->|"HTTPS, home network"| B["Self-hosted instance at home<br/>own domain b.example"]
  A <-->|signed gRPC over TLS| C
  A <-->|"signed gRPC over TLS, directly<br/>or through the self-hoster's own tunnel"| B
  C <-->|"signed gRPC over TLS, directly<br/>or through the self-hoster's own tunnel"| B
  A & B & C -->|HTTPS| S["Open Library<br/>Google Books"]
```

All instances are equal, also the cloud instance. There is no central server and no relay.
A home instance is reached directly, or through a tunnel that its owner runs.

### Diagram 2: inside one instance

```mermaid
flowchart TB
  I["Internet: browsers and other instances"] -->|"HTTPS 443"| P["Reverse proxy, ends TLS"]
  P -->|"HTTP 8480: instance document,<br/>web app only when opted in"| G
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

By default, the internet reaches only the document and the federation calls. Port 8484 checks each signature.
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
- The app shows an address always complete and with A-labels. A domain with letters of another alphabet then starts with
  `xn--` and doesn't look like a known domain.
- A friendship belongs to an account, not to a name. A new account with the name of a deleted account has no
  friendships.

### Key material

| Item | Decision | Reason |
|---|---|---|
| Storage | A PKCS #8 file, `/data/federation/instance.key`, mode 0600. The database has only the public key. | A database dump doesn't contain the private key. |
| First start | The service creates the key only when the database has no public key. | |
| Missing or different file | `federation` doesn't start, and the message names the expected key ID. In the all-in-one image, the other services start, and the own library works. | A lost volume must not silently make a new identity, because this pauses each friendship with another instance. |
| New identity | Only with the command `new-identity <domain>` on the server, in two steps. No route has it. It says that each friend must confirm the new key. | |
| Backup | The file is part of the backup of the instance. The settings drawer asks for a new backup after each rotation and shows a warning until the administrator confirms it. | After a rotation, the old backup is useless. |
| Use | The key signs requests and key rotations. | One key is simple to pin and to save. Each use signs a text with another fixed prefix, so a signature of one use is never valid for another one. |
| Library | The JDK (`Ed25519` in `java.security`) signs and verifies. | The project uses JDK 21. No new library is needed. |

### What is public

| Data | Who can see it |
|---|---|
| The domain, the public keys, and the endpoints | Everyone |
| The feature list | Each instance that sends a valid signature |
| The release of the software | Each instance with an active friendship |
| Whether a user name exists | Federation doesn't show it. With the registration mode `open`, everyone who reaches the web app can test names with a registration (`USER_NAME_TAKEN`). Use the mode `invite`, which is the default. |
| The friends of a user | The user, the other user of each friendship, and both instances. No call returns a list. An administrator can read the database. |
| The library of a user | The user and the active friends |

### Friendship states

Each instance stores its own record for each of its users.

| State | Meaning | Next states |
|---|---|---|
| `SENT` | The user sent a request. | `ACTIVE`, `ENDED` |
| `RECEIVED` | The user got a request. | `CONFIRMING`, `DECLINED`, `ENDED` |
| `DECLINED` | The user declined. The sender doesn't know it (P-046). | `CONFIRMING`, `ENDED` |
| `CONFIRMING` | The user accepted, and the other instance doesn't know it yet. It ends after 30 days without an answer, so that it doesn't block the address. | `ACTIVE`, `ENDED` |
| `ACTIVE` | Both users can visit. | `ENDED` |
| `ENDED` | Final. The record stays for 30 days, so a late message can't start the friendship again. | |

### Diagram 5: the states of a friendship

```mermaid
stateDiagram-v2
  [*] --> SENT: send a request
  [*] --> RECEIVED: get a request
  SENT --> ACTIVE: the other user accepted
  RECEIVED --> CONFIRMING: accept
  RECEIVED --> DECLINED: decline
  DECLINED --> CONFIRMING: change of mind
  CONFIRMING --> ACTIVE: the other instance knows it
  CONFIRMING --> ENDED: remove, cancel, or 30 days
  SENT --> ENDED: cancel or 30 days
  RECEIVED --> ENDED: block, cancel, or 30 days
  DECLINED --> ENDED: 30 days
  ACTIVE --> ENDED: remove or block
  note right of ACTIVE: Can be paused or not available
```

Each instance has its own record with one of these states. Only `ACTIVE` without a pause gives access.
"Paused" and "not available" are conditions that can end again. `ENDED` is final.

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
  A-->>U: Shows the full address and "this person will see your library"
  U->>A: Send
  Note over A: Stores SENT
  A->>B: Read the public document
  B-->>A: The list of keys
  alt The key of the link isn't in the list, also not 1 hour later
    Note over A: Sends nothing. Ends the request
    A-->>U: The invite isn't valid. Ask for a new one
  end
  A->>B: RequestFriendship with a proof of the code
  Note over B: The proof is valid. Marks the link as used, stores the friendship
  B->>A: ConfirmFriendship
  Note over A,B: Both store ACTIVE
  B-->>V: Letter: who used the link
```

The link works one time (P-045). The person who made the link already agreed, so nobody has to accept.
A wrong, old, or revoked code becomes a normal request. The maker of the link sees who used it.

### What each action does

| Action | Own instance | Message | The other user sees |
|---|---|---|---|
| Send a request | `SENT` for 30 days, then `ENDED` | `RequestFriendship` | A new request |
| Accept | `CONFIRMING`, then `ACTIVE` | `ConfirmFriendship` | The friendship is active |
| Decline | `DECLINED` until the request expires | None | Nothing. The request stays "sent". |
| Cancel a request | `ENDED` | `EndFriendship` | The request disappears |
| Remove a friend | `ENDED`. The letter about the used invite of this friend goes too. | `EndFriendship` | The friend and the letter about the used invite disappear, without a reason |
| Block | `ENDED`, and the address is on the block list of the user | `EndFriendship`, only when a sent request or a friendship exists | The same as for a removal. For a waiting request, the same as for a decline. |
| An administrator turns the account off (P-079) | The records stay. The user can't sign in, and the messages in the outbox wait. | None | "Not open at the moment". A new request gets the usual answer and has no effect. |
| An administrator deletes the account (P-079) | All records are gone. The end messages wait in the outbox until they arrive or 30 days are over. | `EndFriendship`, when a sent request or a friendship exists | The same as for a removal |
| Unblock | The address leaves the block list. No friendship returns. | None | Nothing |
| Revoke an invite link (P-057) | The link is deleted. A used link stays, with an error. | None | Nothing. A later request with this link is a normal request. |
| Send a request with an invite link that has a wrong key (P-058) | `SENT` until two documents without the key, then `ENDED` with the mark "invite not valid". Only the sender sees the mark, until the sender puts it away or the 30 days end. | None | Nothing. No message leaves the instance. |
| Paste an invite link while a request from its address waits | When the instance has the key of the link: the same as "Accept". Otherwise: `SENT` with the link, and the letter stays. | `ConfirmFriendship`, or `RequestFriendship` after the check of the link | The friendship is active, or a new request |

For an account that is off or deleted:

- `federation` asks `library` for the state at each call. It stores no copy, so the state has an effect at once.
- An account that is off answers other instances as an account with a [rule](#messages-and-states). A new request is dropped, and a read
  gets `FRIENDSHIP_PAUSED`. The other user can still end the friendship.
- A friend on another instance can't tell an account that is off from a pause by a rule. Two users of one instance have no rule between
  them, so there "not open at the moment" always means that the account is off.
- A friend can't tell a deletion from a removal, on this instance and on another one. Every end of a friendship removes the letter about
  the used invite. The cleanup removes such a letter from an older release.
- A user can send a request to a name before or after its deletion. The own request stays "sent" in both cases. A block of the name stays
  too. A change would show that the account existed (P-046).
- An end message has the name of the deleted user, because the other instance needs it. So `federation` keeps this name for at most 30 days.
- [Accounts of the instance](architecture.md#accounts-of-the-instance) has the routes and the steps of a deletion.

### Messages and states

An account has at most one live record for one address. All states except `ENDED` are live. A record also keeps the
superseded ID, when a crossing request replaced the own one. A message matches a record by the domain, both users,
and the current or the superseded ID.

**The key of this friendship.** Each record stores the key of the other instance, from the first message on. For a sent
request, it is the key that the instance trusted for the domain at this time. For a received request, it is the key of
the signature. A proven rotation replaces the key in all records of the domain. Only a confirmation of the user
replaces it with an unproven key.

`RequestFriendship` gets the same answer (OK) in each row. The service handles it after the answer.

| Record of the receiver | `RequestFriendship` with a new ID | `ConfirmFriendship` with a matching ID | `EndFriendship` with a matching ID | Valid read with a matching ID |
|---|---|---|---|---|
| None, or only `ENDED` | `RECEIVED`. With a valid invite proof: `CONFIRMING`. | `NOT_FOUND` | OK, no change | `NOT_FRIENDS` |
| `SENT` | Both users agreed: `CONFIRMING` with the new ID. The own ID becomes the superseded ID. | `ACTIVE`, OK | `ENDED`, OK | `NOT_FRIENDS` |
| `SENT` with an invite link whose key isn't confirmed | `SENT` stays. The user gets a normal letter, and accepts or declines it. Also with a valid invite proof. | `ACTIVE`, OK. The other instance has the ID only after the check of the link. | `ENDED`, OK | `NOT_FRIENDS` |
| `RECEIVED` | `RECEIVED` with the new ID, in the same letter. With a valid invite proof: `CONFIRMING`. | `NOT_FOUND` | `ENDED`, OK | `NOT_FRIENDS` |
| `DECLINED` | `DECLINED` with the new ID and the old expiry. No new letter. With a valid invite proof: `CONFIRMING`. | `NOT_FOUND` | `DECLINED` stays and is marked as canceled, OK | `NOT_FRIENDS` |
| `CONFIRMING` | `RECEIVED` with the new ID: the sender canceled the accepted request. With a valid invite proof: `CONFIRMING`. | Only when both requests crossed: `ACTIVE` with the smaller ID, OK. Otherwise `NOT_FOUND`. | `ENDED`, OK | `ACTIVE`, and the answer |
| `ACTIVE` | The friendship stays. A letter says "asks again, this can be another person". See below. | OK with the active ID | `ENDED`, OK | The answer |
| `ACTIVE`, paused by a rule for the account, or the account is off | Dropped, no letter. The user can't accept it during the pause. | OK with the active ID | `ENDED`, OK | `FRIENDSHIP_PAUSED` |
| `SENT`, and the signature has another key than the record | No new state. The user gets a letter "this address has a new lock". | `FRIENDSHIP_PAUSED`, no change | `FRIENDSHIP_PAUSED`, no change | `NOT_FRIENDS` |
| `ACTIVE`, and the signature has another key than the record | The same as in the row above | `FRIENDSHIP_PAUSED`, no change | `FRIENDSHIP_PAUSED`, no change | `FRIENDSHIP_PAUSED`, no change |
| `RECEIVED`, `DECLINED`, or `CONFIRMING`, and the signature has another key than the record | The same as in the row above | `NOT_FOUND`, no change | OK, no change | `NOT_FRIENDS`, no change |

- The three rows about another key apply first. A request with another key never counts as an agreement, also not when the
  user has a sent request to this address, and also not with a valid invite proof. When the user accepts the letter, the
  user confirms the new key: the old record ends, and the new ID becomes `CONFIRMING` with the new key.
- **A crossing request and an invite link.** The user agreed to the instance with the key in the link, and not to each instance with this
  address. So a crossing request is an agreement only when the key of the link is the key of the signature, or an older key with a proof in
  its list. Otherwise, a false certificate for the domain could start the friendship before the check of the link, and read the library. The
  neighbors of this rule:

  | Own request | The crossing request |
  |---|---|
  | By address, without a link | An agreement. The document at the first contact is the only proof. |
  | With a link, and the document has the key of the link | An agreement, also when the own request didn't arrive yet |
  | With a link, and the own request arrived | An agreement. The own request went out only after the check of the link. |
  | With a link whose key isn't confirmed | A letter. The own request continues. |
  | With a link, and the other user uses an own link of this user | As in the two rows before. Without the key of the first link, it is a letter, and the code of the second link stays open. |
  | With a link whose key isn't confirmed, and a rule for the account | Dropped, because nobody agreed yet |

- In the states `RECEIVED`, `DECLINED`, and `CONFIRMING`, a message with another key gets the same answer as "None"
  (T-091). Otherwise an instance could send a request to a guessed name, change its own key, and learn from
  `FRIENDSHIP_PAUSED` that the user exists. P-046 forbids that. `CONFIRMING` belongs to this group, because the other
  instance doesn't know yet that the user accepted.
- In the state `SENT`, the own user sent the request, so `FRIENDSHIP_PAUSED` shows nothing new. A final `NOT_FOUND` would
  lose the request of a friend who lost a key and then accepts.
- For a read, the check of the state comes before the check of the key. So only an `ACTIVE` record answers with
  `FRIENDSHIP_PAUSED`.
- A rule for the account drops a new request also in the other states, except `SENT` with the same key: there, both users agreed
  already, when the key of an invite link is confirmed. The record becomes `CONFIRMING`. During the pause, it gives no access, and the confirmation waits in the outbox.
- When a record has the current key of the domain, a request with an older key of the domain is dropped. A letter about the
  old key would ask the user to end a good friendship.
- For a read, only the records in `ACTIVE` and `CONFIRMING` count. The other instance selects the ID of its requests, and one ID
  can be in the records of two users. A request or a decline must not change the answer to a read (P-046).
- A record that ended because of an invite link with a wrong key counts as "None" in each row. A later request of the other user is a
  normal letter and no agreement.
- A message with the ID that the record already has changes nothing.
- A message with an ID that doesn't match, or with a wrong user, gets the same answer as "None".
- The service ignores a new request when the user blocks the address or its domain, also with an invite proof.
- A canceled `DECLINED` record keeps later requests quiet until it expires.
- A request for an `ACTIVE` pair is never accepted automatically. The other instance has at most one live record, so the
  request means that it lost the record, or that the name belongs to a new account. When the user accepts the letter,
  the old friendship ends and the new ID becomes `CONFIRMING`. A valid invite proof does the same, because
  the maker of the link agreed.

Answers that the caller gets, with a valid signature:

| Call | Answer | Record of the caller |
|---|---|---|
| `RequestFriendship` | OK | `SENT` stays |
| `ConfirmFriendship` | OK | `ACTIVE` with the ID in the answer |
| `ConfirmFriendship` | `NOT_FOUND` | `ENDED` |
| `EndFriendship` | OK | `ENDED` stays, and the message leaves the outbox |
| A read | OK | The mark "not available" is removed |
| A read | `NOT_FRIENDS` | No new state. The room closes, and the card gets the mark "not available". The user can remove it. |
| A read | `FRIENDSHIP_PAUSED` | No new state. The room closes, and the card says "not open at the moment". |
| `ConfirmFriendship`, `EndFriendship` | `FRIENDSHIP_PAUSED` | No change. The message stays in the outbox. |
| All | All other errors, or no valid signature | No change |

When two requests cross, both instances can become `CONFIRMING` with different IDs. The two `ConfirmFriendship`
messages then meet. Each one has the superseded ID, and both instances take the smaller one. When only one request is
live, for example after a block and an unblock, the live one wins.

**Order.** These rules keep the two sides equal when messages are late or lost:

- The sender keeps one order for all messages of one account and one address, not for each friendship. The next message
  goes out only after a signed answer to the one before it.
- The receiver puts `RequestFriendship` and `EndFriendship` into the same inbox and handles them in their order. It checks
  the key before the answer. `ConfirmFriendship` and a read first handle the waiting messages of the same pair.
- Each ID that another ID replaced leaves an `ENDED` marker for 30 days. A late message with this ID changes nothing.
- The caller uses an answer only when the ID of the message is still in its record.
- When an `ACTIVE` record ends and a letter "asks again" waits, the letter stays, and the record becomes `RECEIVED` with
  the ID of the letter. When the letter itself is canceled, only the letter disappears.

**What remains.** Without a cancel or a removal, crossing requests always end equal. With a cancel or a removal at the same
time, a rare order of messages can still leave one user with "sent", or both with an active friendship under different
IDs. This gives nobody access, and a visit shows "not available". The recovery is always the same: both users
remove the card, and one of them adds the other again. "Sent" and `CONFIRMING` end after 30 days in any case. The app shows
this text on a card that is "not available".

A user who sends a request to a person whose request waits accepts this request. After a decline, the user sends a new request,
because the letter is gone: the user can't see its key, and the other user can have canceled. An invite link accepts a waiting request only
when the instance has the key of the link. When the old request still exists, the two
requests cross, and both users are friends. The new request keeps the key of the declined one. So when the instance has a new
key now, the user sees the new lock before the request goes out. On one instance, the declined request is accepted.

**A pause** is a flag of a live record in any state. It gives no access. It has these causes:

- The key of the other instance changed without proof, and this user didn't confirm it yet.
- The administrator blocks the instance, or turned off federation for the account.

During a pause because of the key, the outbox for this domain waits. Otherwise a new owner of the domain gets the IDs and
the user names of the old friendships. After the confirmation of a user, only the messages of this friendship go out,
with the new key as the expected key. A user can always end a paused friendship on the own side. The message then waits,
and expires after 30 days.

### Blocks of the user

A user blocks an address or a complete domain with all names under it. A block of a domain never matches a user of the own
instance. A hostile instance can create any number of
user names, so a block of one address isn't enough against it. The user names a domain in the address book, or selects
it in a letter.

### Invite links

```
https://b.example/invite#to=kim@b.example&key=<key ID of b.example>&code=<26 characters, base32>
```

| Rule | Reason |
|---|---|
| The code has 130 random bits, works one time, and expires after 7 days. A user has at most 20 open codes. | Nobody can guess it. |
| The code and the address are in the fragment (after `#`). | A browser doesn't send the fragment, so server logs and link previews don't get the code. |
| The link has the key ID of the maker's instance. The instance of the sender sends the request only when this key ID is in the key list of the document, and until then a request from this address is only a letter. Without the key in two documents, the sender gets the [notice](#the-notice-about-a-wrong-key) that the invite isn't valid. | It protects the first contact. Otherwise a false certificate could confirm the friendship and read the library of the sender. |
| The user pastes the link into the own room. The page at `/invite` only says this. It doesn't say whether the user or the code is valid. It exists only when the web app is public. | The link needs no public page. |
| Before the request is sent, the app shows the complete address with A-labels and the text "This person will see your library", with the switches. | The friendship starts at once. A look-alike domain must be visible first. |
| The maker gets a letter with the address of the person who used the link. | A forwarded link can reach another person. |
| A valid code needs no free place in the list of waiting requests. | A full list must not stop a wanted friend. |
| The maker sees the own links and can revoke an open one. The list never has the code. See [F17](#f17-friends-follow-ups). | A link can reach a wrong chat. |

An instance without a domain has invite links too, for friends on the same instance. Such a link starts with the address in
`GATEWAY_PUBLIC_URL`. It has only the user name in `to`, and no `key`. `InviteLink` in `shared/domain` writes and
reads both forms:

- It rejects a link when the domain at the start isn't the domain in `to`.
- It rejects a link without a domain when the own address has one. Such a link comes from another instance. The same
  name here can be another person, who would get the request.
- When both have no domain, it keeps the address at the start of the link. The app compares it with its own address and
  shows a difference before the user sends the request.

When the maker already has 500 friends and sent requests, a valid code makes a normal request, and the code stays open. The
sender sees "sent" and no error, so the sender doesn't learn the reason (P-046).

When the user already has a request from the maker, and it has the key of the link, the use of the link accepts this request, and the code
stays open. A request with another key stays a letter, and the instance sends a new request with the link.

The request doesn't have the code. It has a proof:

- `key` = SHA-256 of `art-library-invite-v1`, the address of the maker, and the code, each on its own line.
- `invite_proof` = HMAC-SHA-256 with `key` over `friendship_id` in base64url, the address of the sender, and the address
  of the maker, each on its own line.

The receiver stores only `key`, the times, and the last 4 characters of the code. It deletes `key` when a person uses the link. It compares the proof with each open code of the recipient, in constant
time. So a third party that reads the request can't use the code for its own domain. The stored `key` is as good as
the code: a stolen database opens the invites that are still open, for at most 7 days. The 4 characters leave 110 random bits.

### Who learns what

| Step | Instance of the sender | Instance of the recipient |
|---|---|---|
| Request | The request is delivered. It doesn't learn whether the user exists. | The address and the display name of the sender |
| Accept | The display name of the recipient | The request is still valid, or it isn't |
| Decline, block of a waiting request | Nothing | |
| End | The friendship ended, and which side ended it | The same |
| Visit | The library that the owner shows | The name of the visitor, the time, and the covers that the visitor opens. The app doesn't show them to the owner (P-049). A changed instance or its administrator can record them. |
| Request with an invite link that has another key | The key in the link isn't in the public document. | Nothing, except for a load of the public document |
| Copy of a book to the own wishlist | The book, and for a manual copy the cover | One more read of a cover when the copy is a manual edition. It looks the same as a cover in a visit. |

"You can't see the friends of a friend" (P-010) holds because of these rules:

- No message has a list of friends or the number of friends.
- The answer for a room has no friends, no visitors, and no names of other users.
- The error for "no such user", "not your friend", and "friendship ended" is the same.
- These rules also apply between two users of one instance.

What the design can't hide:

| Observer | Learns | Doesn't learn |
|---|---|---|
| The instance of a friend, and its administrator | The friendships between its own users and yours. Each visit with its time and the opened covers. The library that you show to its users. | Friendships with a third instance. Hidden books. The books of a visitor. |
| The administrator of the own instance | Everything in the database. The app shows only the domains of known instances. On a small instance, this list is a hint for friendships. | |
| A curious instance that guesses | Nothing. Each friend request gets the same answer, and each failed signature too. | Whether a user or a friendship exists, and which instances know each other |
| A network observer | The two domains are in contact, the time, and the amount of data | Users and content |
| The operator of a tunnel or of a rented server in front of a home instance | The same as a network observer | Users and content, as long as the operator has no false certificate. With one, the operator can read all visits and requests, but can't change them without notice. See [Certificates](#domain-and-certificate). |
| The operator of a proxy that ends TLS | Users and content of all calls | |

When an instance has one user, contact between two domains shows a probable friendship. Only an anonymity network can
hide this, and that is out of scope.

### What a friend can read

| Data | Default | Control of the owner |
|---|---|---|
| Each opened room (wing) and the order of the rooms | Yes, at once (P-163) | Close the room for all friends |
| Shelves with their names and the order | Yes | Close the room |
| Items on the shelves, in the order of the owner | Yes | Hide one item (P-044) |
| Wishlist cart | Yes | One switch for all rooms (P-042) |
| Metadata and cover of each visible book, also for a manual edition | Yes | Hide one book |
| Display name | Yes | None |
| Design of the room | In milestone 3 | |

#### What a friend gets

The table has each fact of a visible item. The owner has five switches: ratings, dates, reviews, wishlist, and progress (P-162). They count for all
rooms and all friends. `VisibleFacts.kt` in `library` is the only place of the rule.

| Fact | Books | Films and series | Games | A friend gets it |
|---|---|---|---|---|
| Kind, status with its name and color, format | Yes | Yes | Yes | Always |
| Stands, face-out, starts a stack, or lies on the item before it (P-158) | Yes | Yes | Yes | Always |
| The parts of the cover on a standing and on a lying item (P-141), on the lid of a can, and on the front of a case (P-259), only while the record has the picture of the part. The key of the picture never leaves the instance. | Yes | Yes | Yes | Always |
| The same for the lid of a can | – | Yes | – | Always |
| Copies: medium | – | Yes | – | Always |
| Main edition and copies: platform, case, store, own name and code | – | – | Yes | Always |
| Number and order of the lines (reads, watches, plays), and the season of each line | Yes | Yes | Yes | Always |
| Date of a line (T-102 has the rating of a line as a number of quarters from 4 to 40) | Yes | Yes | Yes | Switch "dates" (P-043) |
| Place of a showing: cinema, home, elsewhere | – | Yes | – | Switch "dates" |
| Rating of a line, and of an opinion without a finished line (P-086) | Yes | Yes | Yes | Switch "ratings" (P-043) |
| Review of a line and of an opinion | Yes | Yes | Yes | Switch "reviews" (P-043) |
| "Story" or "everything", and the minutes of a play | – | – | Yes | Switch "progress" |
| Total time that the owner wrote | – | – | Yes | Switch "progress" |
| Episodes seen in a season | – | Series | – | Switch "progress" |
| "Not finished" of a season that isn't finished | – | Series | – | "Progress" together with "ratings" for the rating, and with "reviews" for the review |

- An owner hides the opinion "Not finished" of a complete series with the ratings and the reviews only, as the one of a book.
- No answer says that a switch is off. A hidden value looks the same as a missing one.
- A season whose visible values are all gone is absent.
- A fact of another kind is absent: a book has no hours, and a film has no season. The reader's instance checks it too.

| Part of the record | Books | Films | Series | Games |
|---|---|---|---|---|
| Title and cover | Yes | Yes | Yes | Yes |
| People | Authors | Directors | Creators | Studios |
| Year | The date of the edition | Yes | Yes | Yes |
| Other parts | Subtitle, publisher, pages, sizes, language, ISBN, key of a public source | Minutes | Seasons: number, name, episodes, year | – |

A friend never gets the other parts of a record: the original title and its language, the publishers, editions, and parts of a game, the keys of outside
sources, and that a user typed the record.

#### What a friend never gets

A friend never gets these data: hidden items and their number, that a room is closed or how many other rooms exist, the ID of a stack, the time when an
item was added, the revision of the library, account IDs, sessions, the account that made a manual edition or a manual record, and other friends.

A book in the crate is out of the library. A friend gets the same answers as for a deleted book, and nothing says that the crate exists.

A friend also never gets the private notes of an item (P-075), and no switch shows them:

- No message for friends or for other instances has a field for them. `PrivateNotesContractTest` checks each message.
- The filter doesn't read their table.
- A change of the notes doesn't end a visit and changes no byte of an answer. So a friend can't tell that notes exist.
- The copy of a book for the wishlist has no notes.
- `PrivateNotesTest` and `TwoInstancesTest` compare the complete answers with and without notes, on one instance and between two.

A friend never gets a crossed-out line, and no switch shows it (P-125):

- When the owner crosses out a read or the line "Not finished", a friend gets the same answers as after its deletion, at once. A friend who saw the
  line before can notice that it is gone. "Write it again" brings it back for the friend too.
- When the owner rubs it out, no byte, version, limit, or counter changes. So a friend can't tell whether a line still waits on the card.
- A crossed-out private note is as invisible as the note.
- No message for friends or for other instances has a field for it, and the filter doesn't read the table. The copy for the wishlist has no such line.
- `CrossedOutLinesTest`, `SharedLibraryPropertyTest`, `CrossedOutLinesPrivacyTest`, and `TwoInstancesTest` compare the complete answers with those after
  a deletion. `SharingServiceTest` checks that the code for friends never names the table, and `PrivateNotesContractTest` checks the messages.

- The `library` service of the owner applies the switches before the data leaves it. The instance of the reader
  gets no hidden data.
- The switches and the hidden books exist only on the instance of the owner. For the design of the filter, see
  [Hidden data](#hidden-data).
- The app shows the switches and the number of reviews before the first friend request, the first acceptance, and
  the first invite link of a user. The defaults stay on (P-043). Users wrote their reviews in a private app before
  friends existed, so they must see this choice first. `library` stores the confirmation and makes the rule true: until the user confirmed, a friend gets
  the answer of a closed room for each room. No server rejects a request, an acceptance, or a link without it.
- The switches are the same for all friends. Rules for single friends need groups, and groups are a step to a
  social network.
- When the owner hides the dates, the reads keep their order. A read without a date (P-069) then looks the same as each other
  read.
- When the switches hide each value of an opinion, the item has no opinion. A friend can't tell that it exists.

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
  "endpoints_version": 1782040000,
  "endpoints_signature": "<base64url, 64 bytes, by the last key>",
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
| Each key after the first one has a valid signature by the key before it | A false list must not make a real key look old. |
| The last key signs the endpoints and their number `endpoints_version`. Without a valid signature, the keys are still valid, but a new endpoint gets no call. | Someone who controls the web host or a cache for a moment must not get the messages and the visits. |
| `endpoints_version` rises with each change of the endpoints, and it is at least the time of the last start. A new endpoint with the same or a lower number gets no call. | An old document has a valid signature too. Its endpoint can belong to somebody else now. |
| The caller tries the endpoints in order | An instance can have a second address, for example during a move. |
| The document has no users | [WebFinger][rfc7033] answers for single users, and its section 9.3 names the discovery of valid addresses as an abuse. |

The signed text of the endpoints is `art-library-endpoints-v1`, the domain, the last public key in base64url, `endpoints_version` as a
decimal number, and then `host:port` of each endpoint in the order of the document. Each value is on its own line. Each line has a line
feed at the end, also the last one.

The number is from 1 to 253,402,300,799. When the endpoints change, the instance takes the highest of its last number plus 1 and the
current Unix time in seconds. So the number also rises after the restore of a backup that doesn't know the last one.

- The gateway serves the document of its own instance, because it already serves HTTPS through the reverse proxy.
- The document changes only with a new key or a new endpoint. So a static web server can serve it. A user can have
  the address `kim@example.org` while the service runs on `books.example.org`.
- The cache time is 24 hours. A failure is cached for 5 minutes, then longer up to 1 hour. Matrix recommends similar
  times ([server-server API][matrix-s2s]).

### Pinning a key

In a valid document, each key after the first one has a signature by the key before it. A document with a missing or wrong
signature isn't valid. So nobody can add the key of another owner to a list, and an instance stores only keys with this
proof as older keys.

The first contact uses the key from the document. The certificate of the domain protects it. Then the instance stores
the key for the domain (a pin). These are the cases for a later document:

| The document has | Action |
|---|---|
| The pinned key as the last key | No change. A pause because of the key ends. |
| The pinned key at any place, then newer keys | A rotation. The instance stores the new list. No user sees it. The list doesn't need the oldest keys: with the limit of 20 keys, an instance drops them. |
| A list that ends with an older key: a key with a proof that a later key replaced it | Old data, for example from a cache, a static host, or a backup. The instance ignores it, as a failed load. This row applies before the row for a rotation, also when the pinned key signed the older key: an instance never goes back to a replaced key. |
| Any other list of keys | The key changed, and there is no proof. The instance starts a recheck. |
| Nothing: an error, a timeout, a 404, or a document that isn't valid | A failed load and never a key change. The pinned key stays valid. |

The recheck protects against a short attack on DNS or on the web host:

1. The instance loads the document again after 1, 3, and 6 hours. In this time, it uses only the pinned key.
2. When each load has the same new key, all friendships with the domain pause, and the users see the question (P-053).
3. From now on, the instance also checks signatures with the new key. It accepts `GetCapabilities` and new friend
   requests. The letter shows "This address has a new lock". For an existing record, the new key changes nothing. The
   answer depends on the state of the record, see [Messages and states](#messages-and-states).
4. When a user confirms the new key for a friend, only this friendship uses the new key.
5. When the pinned key returns before that, the pauses end.
6. When no record in `SENT`, `CONFIRMING`, or `ACTIVE` has the old key any more, the new key becomes the pinned key. A request
   that waits or was declined doesn't count, because the other instance can see that its old key ended (P-046). Its letter still shows the
   new lock.

- After a pause, each user sees "The library of this friend has a new lock" and confirms or ends the
  friendship (P-053). The confirmation of one user applies only to the friendships of this user.
- A pause protects against a new owner of an expired domain. The new owner has the domain, but not the old key.
- The instance needs both proofs. The certificate alone trusts each new owner of a domain. The pin alone fails when
  an administrator loses the key.
- The pin protects both directions, because requests and answers have signatures. A false certificate gives an
  attacker the content, but not the power to change it.

**Endpoints without a proof.** The document has the trusted key and other endpoints than before. They have no valid signature, or their
number isn't higher than the last one:

- The instance continues to call the last endpoints with a proof. So a false document stops no message and no visit.
- It loads the document again after 1, 3, and 6 hours, and then each hour. The settings show the error "no valid document", also after a
  call with success.
- The error ends with a higher number and a valid signature, or when the document has the last endpoints again.
- No user can accept such an endpoint.
- Without an endpoint that has a proof, for example at the first contact, the instance stores the key and holds all messages.

The instance stores the endpoints and the highest number for the pinned key and for the offered key separately. So the owner of an offered
key leaves nothing behind when the pinned key returns. After a rotation with a proof, the endpoints stay, and the numbers of the new key
start again.

The instance loads the document again in these cases:

- The cache time is over, and an own user sent a request to the domain, has a friend there, or has a message in the outbox. A
  received request or a declined one isn't a reason: the other instance sees the load on its own web server, and that would tell
  that the recipient exists (P-046). Without such a reason, the key ends with the cache time, and the next call of the other
  instance causes the load.
- A signature has an unknown key ID. The limit is one load in 5 minutes for each domain. The limits for all these loads hide
  which domains the instance knows, see [Limits](#limits).
- A connection fails for all endpoints.

A load never happens inside a call of another instance. The service answers first and then starts the load. A
failed load doesn't stop the checks with the pinned key.

### Safe connections

A user or another instance selects the domain, so the service must not reach internal systems (SSRF). These rules apply
to the document and to the endpoints:

- The document: only port 443. An endpoint: port 443, or a port from 1024 to 65535.
- The service resolves the name one time and checks every address in the answer. One forbidden address rejects the name.
- An answer with more than 64 addresses isn't valid. The service tries at most 2 addresses of each IP version. Otherwise one
  document makes it open thousands of connections to a third party.
- The service connects to a checked address, and uses the name for SNI and for the check of the certificate. It doesn't
  ask DNS again.
- No redirects.
- An IP address in place of a name isn't valid.

Forbidden addresses:

| Kind | IPv4 | IPv6 |
|---|---|---|
| Unspecified, local | `0.0.0.0/8`, `127.0.0.0/8` | `::`, `::1` |
| Private | `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` | `fc00::/7`, `fec0::/10` |
| Shared by a provider (CGNAT) | `100.64.0.0/10` | |
| Link | `169.254.0.0/16` | `fe80::/10` |
| Multicast, reserved, broadcast | `224.0.0.0/4`, `240.0.0.0/4` | `ff00::/8` |
| Protocols, tests, documentation | `192.0.0.0/24`, `192.0.2.0/24`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `192.88.99.0/24` | `2001::/23`, `2001:db8::/32`, `3fff::/20`, `100::/64` |
| IPv4 inside IPv6 | | `::ffff:0:0/96`, `::/96`, `64:ff9b::/96`, `64:ff9b:1::/48`, `2002::/16` |
| All other addresses that aren't global | | All outside `2000::/3` |
| Metadata services of a cloud, also with the setting for private addresses | `169.254.169.254`, `169.254.170.2`, `169.254.170.23`, `100.100.100.200`, `192.0.0.192`, `168.63.129.16` | `fd00:ec2::254`, `fd00:ec2::23`, `fd20:ce::254`, `fd00:c1::a9fe:a9fe`, `fd00:42::42` |
| The own public address | As resolved for the own domain and endpoint. Only the self-test can use it. While the instance doesn't know it, each address is forbidden. | The same |

`FEDERATION_ALLOW_PRIVATE_ADDRESSES` allows only the rows "Private" and "Shared by a provider", and local addresses in
tests.

### Rotation and revocation

1. The administrator starts the rotation in the settings drawer.
2. The service loads its own published document. When this fails, or the document doesn't have the current key, the rotation doesn't
   start, and the administrator sees the reason. Without the document, no friend can check the new key.
3. The service makes a key and signs it with the old key.
4. The public document and the signatures change to the new key in one step.
5. The service calls `GetCapabilities` on each instance with a friend. The unknown key ID makes the other instance load the
   document.
6. The service deletes the old key.

The public document never has a key that the service doesn't sign with. Otherwise a friend loads the document, trusts the
new key, and rejects each signature with the old one.

The signed text of a rotation is `art-library-key-rotation-v1`, the domain, and the two public keys in base64url,
each on its own line. Each line has a line feed at the end, also the last one.

There is no separate revocation. A rotation is the revocation:

- A stolen key can sign requests until the peers load the new document. Step 5 makes this seconds for a peer that is
  online. The limit is 24 hours for all others.
- A thief can sign a rotation, but can't publish it without the domain.

For a domain that uses a static document, the administrator uploads the new document before step 4. The settings drawer
shows the text of the document and waits for it. The service loads the own published document every minute and continues
when it has the new key. So the two kinds of hosting need no setting: during this load, the document of the service has a random name in
`protocols`. A static document doesn't have it.

The network can change while a rotation waits, so that the service can't load its document any more. Then the administrator confirms
that other instances can load it (`FinishKeyRotation`), and the service continues without the check.

### Rules of the administrator

| Mode | Contact with other instances |
|---|---|
| `off` (default) | None. The document returns 404. Friends on the own instance work. |
| `open` | All instances except the blocked ones |
| `allowlist` | Only the listed instances |

- **A domain alone turns nothing on.** It prepares the instance: the first start with a domain creates the key, and the administrator can run the
  self-test. The contact starts when the administrator changes the mode. This is the same for a new instance and for an older one.
- `FEDERATION_MODE` sets another mode at the first start with a domain only. Then the mode is in the database, and the administrator changes
  it in the settings drawer. Without a domain, the mode is always `off`.
- In the mode `off`, port 8484 is open when the instance has a domain, because the self-test needs it. It answers a call without a known
  key with the general `UNAUTHENTICATED`, as in each mode, and a call with a valid signature with `INSTANCE_NOT_ALLOWED`. No handler runs. The
  service loads no document of another instance and sends nothing to one. The only exception is the one announced call of the self-test
  (`OwnCalls`): it needs a random nonce and the own key, and it reaches only `GetCapabilities`.
- An entry is a domain, or a domain with all names under it (`*.example`).
- The block list wins over the allowlist, in each mode.
- The administrator can turn off federation for one account (P-052). Then the friendships of this account with other
  instances pause, new requests are dropped with the usual answer, and the user can't send a request to another
  instance. A request that meets an own sent request isn't dropped, because both users agreed. Friends on the own instance still work.
- A block pauses the friendships with this instance. After the unblock they continue.
- A blocked instance gets `INSTANCE_NOT_ALLOWED`. An open block is simpler to support than a silent one, and
  the instance learns nothing about users. It gets this answer only with a valid signature. A blocked domain that the
  service never saw gets the general answer for a failed signature, and the service doesn't load its document.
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
| Proof of the receiver | The TLS certificate of the endpoint, and the signature of the answer |
| gRPC-Web | No. It exists for browsers, and only servers use this interface. |
| Compression | Off for requests, because the digest covers the exact bytes. The receiver rejects a compressed request with `UNIMPLEMENTED` before any check. Gzip for the messages of `ReadSharedLibrary`, when the caller accepts it. Off for covers, because a JPEG doesn't get smaller. The size limits apply after the decompression. |

The service has two ports:

| Port | Interface | Callers |
|---|---|---|
| 8483 | Internal gRPC, plaintext | The gateway only. It trusts each caller (T-039). |
| 8484 | `artlibrary.federation.v1`, plaintext HTTP/2 behind the reverse proxy | Other instances. It trusts no caller. |

A single port isn't safe: one wrong path rule in the reverse proxy would open the internal interface to everyone.

The reverse proxy sends the path prefix `/artlibrary.federation.v1.` to port 8484, and `/.well-known/art-library` to the
gateway. All other paths are closed by default, see [What is public by default](#what-is-public-by-default).

| Proxy | Works | Setting |
|---|---|---|
| Caddy | Yes | `reverse_proxy h2c://federation:8484`. This is the documented default, because Caddy also gets the certificate. |
| nginx | Yes | `http2 on` and `grpc_pass`. The default limit of 60 seconds between two messages ([documentation][nginx-grpc]) is enough, because no call waits longer. |
| Traefik | Yes | The scheme `h2c` for the service ([documentation][traefik-grpc]) |
| Cloudflare proxy | Yes, on port 443 with the gRPC switch ([documentation][cf-grpc]) | Cloudflare can read the data. The signatures show a change. |
| Cloudflare Tunnel | No. A public host name [doesn't support gRPC][cf-tunnel]. | See [Reachable endpoint](#a-reachable-endpoint) for the two ways. The document can stay behind the tunnel. |
| A proxy with HTTP/1.1 to the service | No | gRPC needs HTTP/2 and trailers. |

A proxy must pass all trailers, because the signature of an answer is there. `deploy/two-instances-test.sh` checks this for Caddy, nginx, and
Traefik. [Proxies](proxies.md) has the settings and the result for each proxy.

### Request signing

The signature follows HTTP Message Signatures ([RFC 9421][rfc9421]) with one fixed profile. The headers are gRPC
metadata.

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
| `created`, `nonce` | A second use of the same request. The nonce also connects the answer to the request. |
| `keyid` | An attack with a key of another instance |
| `tag` | The use of a signature from another application |

Rules:

- The verifier accepts exactly this list of parts in this order. A request can't select a weaker list. RFC 9421
  puts [this duty][rfc9421-profile] on the application.
- The digest covers the gRPC content: one byte 0, four bytes with the length, and the message. This content is
  complete before the call starts, because each call in this package has one request message.
- The signer hashes the bytes that it sends, and the verifier hashes the bytes that it got. No side serializes the
  message again. Protobuf has no unique encoding.
- `@authority` isn't in the list. A reverse proxy and a separate host for the endpoint can
  change it, and the verifier then needs to know the original value.

The verifier does these checks in this order:

1. The size of the headers and of the message.
2. The format, the tag, the algorithm, no header two times, and the destination. The caller must not be the own domain,
   except in the self-test.
3. `created` is at most 5 minutes away from the own clock.
4. The digest, and the signature with the stored key of the domain. Without a stored key, or with another key ID, the
   service checks the signature with a fixed dummy key and then fails. So the work is the same.
5. The rate limit for the domain. Each call with a valid signature counts, also when a later check rejects it.
6. The rules of the administrator for the domain.
7. The nonce. The service keeps it for 10 minutes. The store has a limit, and a full store rejects calls with
   `RATE_LIMITED`. A rejected call before this check takes no place in the store.
8. The free places, and the rate limits for the user and the friendship.

What the caller learns:

| Failure in | Answer |
|---|---|
| 1, message | `RESOURCE_EXHAUSTED` from the transport |
| 1, headers | `RESOURCE_EXHAUSTED` without a reason. Far above the limit, the transport ends the connection. The gRPC status isn't fixed: a client of grpc-java stops the call itself with `INTERNAL`. |
| 2, destination | `UNAUTHENTICATED` with `WRONG_DESTINATION` |
| 3 | `UNAUTHENTICATED` with `CLOCK_SKEW`, and the time of the receiver in the trailer `art-library-time` |
| 2 (all others) and 4 | One `UNAUTHENTICATED` without a reason |
| 5 to 8 | The exact reason, with a signature. A second use of a nonce gets `UNAUTHENTICATED` without a reason, but with a signature. |

- **The general answer is always the same**, for a wrong signature, an unknown domain, a blocked domain, and a changed
  key in the time of the recheck. Otherwise a stranger could send a request in the name of another instance, and learn
  from the reason or from the time whether the two instances know each other. On instances with one user, this is the
  list of friends.
- After the answer, the service loads the document for an unknown domain or key ID. The loads have limits. They change
  nothing in the answer. Each failed signature waits for 100 ms before the first look at the domain, also when no load is
  necessary. Without this time, a load starts while the server still sends the answer. The answer is then 1 to 5 microseconds
  later, and a stranger can measure which domains have contact.
- All work before a valid signature uses one shared pool, for known and unknown domains. The domain in `keyid` is only a
  claim. A reserved place for a known domain would show a stranger who is known. Reserved capacity exists only after a
  valid signature.
- The caller repeats a call with the general answer after 5, 15, and 60 seconds, with a new signature. Then the normal
  delays of the outbox apply. A user doesn't wait for this: a visit needs a friendship, so both sides already have
  the keys, except after a rotation.
- **Required test:** for a known, an unknown, a blocked, and a changed domain, the status, the trailers, and the text
  are equal, and the distributions of the response time don't differ in a measurable way over 10,000
  calls. The test runs two times: on an idle server, and while other callers fill all places for unchecked calls.
- The nonces are in memory. After a restart, a request can be used a second time for 5 minutes. Each changing call
  is idempotent, so this has no effect. For a read, the attacker needs the content of a TLS connection in any case. For
  the same reason, several processes in the cloud don't need to share the nonces.

### Response signing

The receiver signs each answer to a request with a valid signature, also an error. The signature is in the trailers,
because a stream has its end there. gRPC needs trailers in any case.

```
art-library-response-keyid: b.example#<key ID>
art-library-response-signature: <base64, 64 bytes>
```

The signed text has these lines, each with a line feed at the end:

| Line | Content |
|---|---|
| 1 | `art-library-response-v1` |
| 2 | The domain of the caller |
| 3 | The domain of the receiver |
| 4 | The path of the call |
| 5 | The `nonce` of the request, as in the request |
| 6 | The gRPC status as a decimal number |
| 7 | The value of `art-library-reason`, or an empty line |
| 8 | The number of messages as a decimal number |
| 9 | The SHA-256 hash in base64 over all messages in their order. Each message counts as four bytes with its length (big-endian) and then its bytes, after the decompression. |

Rules for the caller:

- The expected key is the key of this friendship. For a call without a friendship, for example the first request, it is the
  key that the instance trusts for the domain. After a confirmation of one user, the two can differ.
- It uses no part of an answer before the signature is valid. So it holds the complete library or the complete cover in
  memory first. The limits for the memory apply.
- An answer without a valid signature counts as `UNAVAILABLE`. It changes no record. An unknown key ID starts a load
  of the document, and the caller tries again.
- `UNAUTHENTICATED` before a valid signature and the errors of a proxy have no signature. A second use of a request gets a
  signed `UNAUTHENTICATED`. None of them changes a record, and the outbox tries again with a new signature.
- `UNIMPLEMENTED` has a signature for each path in the package `artlibrary.federation.v1`. So the caller can tell an older
  release from a failure. A path outside the package gets it without a signature.
- The trailer `art-library-retry-after` and the text of a gRPC status aren't signed. The caller waits at most 1 hour because
  of the trailer. It never shows the text to a user or an administrator. It shows its own text for the status and the
  reason.

The signature gives integrity and not secrecy. An attacker with a false certificate can still forward a valid request to
the real instance and read the answer. The attacker can't change the answer and can't end a friendship.

RFC 9421 can sign answers too, but it [doesn't recommend trailers][rfc9421], and its text for a digest covers the
bytes with their compression. This short fixed text is simpler to check.

How others do it:

| System | Mechanism | Lesson |
|---|---|---|
| [Matrix][matrix-s2s] | A signature over a JSON object with method, path, origin, destination, and content | The destination is part of the signature. There is no time and no nonce, so a request has no end of validity. |
| [Mastodon][mastodon-security] | An old draft of HTTP signatures, now RFC 9421. A signed date is valid for 12 hours. | Servers must still support the old draft next to the RFC. So this project starts with the final RFC and one profile. |
| ActivityPub in general | The receiver fetches the key and the actor during the call | One post makes [thousands of servers fetch one address][mastodon-stampede]. Here a queue with limits loads keys, one visit causes one read, and nothing is sent to all peers. |

[Notes for implementation](#notes-for-implementation) says how kotlinx-rpc carries these rules.

### Authorization

The receiver decides each read with these data, in this order:

1. The domain, from the signature.
2. The friendship with this ID and this domain, and the reader as the friend in the record. Otherwise `NOT_FRIENDS`.
3. The state: `ACTIVE`, or `CONFIRMING` with the key of this friendship, which becomes `ACTIVE` with this read. All
   others: `NOT_FRIENDS`. The state comes before the key, so another key shows nothing about a record that isn't active.
4. No pause, and the key of the signature is the key of this friendship. Otherwise `FRIENDSHIP_PAUSED`.
5. The switches of the owner.

The receiver doesn't get a session, a password, or a token of the reader. The instance of the reader checks the session
and is responsible for the user name.

### Limits

| Limit | Default |
|---|---|
| Headers of a request | 8 KiB. The transport accepts 32 KiB, so larger headers end only their own call. |
| Message of a request | 64 KiB |
| Message of a response | 1 MiB |
| One page of a shared library | 1 MiB, 64 messages, 500 items, and 2,500 reads. The memory of the parsed objects is at most 14 MiB, by an estimate before the parser. The sender ends a page earlier, at 10 MiB: see [The pages of a visit](#the-pages-of-a-visit). |
| Shared library, all pages | 200,000 items, 2,000 shelves, 100 own statuses, and 1,000 reads of one item. These numbers only stop a broken library. |
| Cover | 8 MiB, and 1,024 messages |
| Calls at the same time in one connection | 32 |
| Calls from one instance | 600 in 1 minute |
| First pages of a library with a complete answer, for one friendship | 30 in 10 minutes |
| Later pages of a library, for one friendship | 1,200 in 10 minutes |
| Later pages that need the complete outline again, because the owner changed something, for one friendship | 30 in 10 minutes |
| All pages of one visit, at the visitor | 64 million characters, and 200 for each item. An item counts as 100 characters more, and a read as 50. |
| Small pages of one visit, at the visitor | 16. Then the pages must have 32,768 characters on average. |
| Library reads with `unchanged`, for one friendship | 120 in 10 minutes |
| Covers for one friendship | 300 in 1 minute |
| Library pages at the same time, sent | 4 for one instance. 256 MiB of memory in total, but at most an eighth of the heap. Half of it for one registrable domain. A page that the reader doesn't take in 10 seconds ends. |
| Answers at the same time, received | 256 MiB of memory in total, but at most an eighth of the heap. Half of it for one registrable domain. The memory of the parsed objects counts too, until the check of the answer ends. |
| Calls at the same time for visits, to the instances of one registrable domain | 4 libraries and 8 covers |
| Covers of friends on other instances at the same time, for one account | 6 |
| Friend requests from one registrable domain | 60 in 1 hour |
| Ends from one registrable domain without a friendship | 60 in 1 hour |
| Friend requests and ends from one registrable domain without a friendship, together | 500 in 31 days |
| Requests and ends that wait in the inbox | 10,000 in total, and 1,000 from one registrable domain. Above it, the answer is `RATE_LIMITED`, and the sender tries again. |
| Friend requests from one user, checked by the own instance | 20 in 1 day |
| Waiting requests for one user | 100 in total, and 10 from one registrable domain. A request with a valid invite proof doesn't count. |
| Friends and sent requests of one user, together | 500 |
| Open invite links of one user | 20 |
| Blocks of one user | 1,000 |
| Loads of documents because of failed signatures | 30 in 1 minute, and 5 for one source. Each failed signature counts, also when no load is necessary. |
| Loads of documents for known domains, when the limit above is reached | 1 in 5 minutes for each domain. The friends have no common limit. |
| Loads of documents for own users | 30 in 1 minute |
| Failed signatures from one source address | 60 in 1 minute, and 300 for one IPv6 network with 48 bits. Then the answer is `RATE_LIMITED`, before the service reads `keyid`. |
| Failed signatures in total | 600 in 1 minute. Then a failed signature starts no load. The checks and the answer stay the same. |

- A registrable domain is the name under a public suffix, for example `example.org` for `a.b.example.org`. Otherwise one
  owner has any number of senders. The list is the [Public Suffix List][psl], with its private part, so two users of one
  dynamic DNS service count separately. The release contains a copy.
- **The loads show nothing about other domains.** A stranger can watch the loads of an own domain on an own web server.
  So a failed signature uses the limits before the service looks at the key, the friendships, and the block list. Each load
  starts next to the others, because a queue shows a load by the delay of the next one. A common limit for
  known domains would show the friends of other users to an account with many own friend domains. Strangers, friends,
  and own users have separate connections and separate threads for DNS.
- **The place in the inbox** is the only limit for the ends of an instance with a friendship, in addition to its 600 calls in 1 minute, because an
  end must always arrive. The limit counts the messages of the sender and never something about a recipient, and it comes before the look at a
  friendship. So the answer above it is the same for each recipient (P-046). `federation` handles one message of each registrable domain in turn,
  so a domain with 1,000 messages delays the message of another domain by one message in each round, not by 1,000.
- Without a friendship, one registrable domain has at most 200 nonces and 8 calls at the same time. So one owner can't
  take the places of all new contacts.
- At the time limit, the service ends a call. When the peer doesn't read the end in 2 seconds, the service resets the
  stream. A connection ends after 5 minutes without a call, and after 30 minutes in any case.
- After a valid signature, known domains have half of the threads and of the calls for themselves. Before it, all callers
  share one pool.
- The source address comes from `X-Forwarded-For` only when the request comes from a configured proxy.
- `FEDERATION_SOURCE_LIMITS=off` switches off the limits for a source address. It is for a tunnel without the PROXY protocol,
  where all callers have one address and one attacker would block all others. Only the administrator sets it. The
  service never switches the limits off by itself, because one attacker as the only caller looks the same. It only
  shows a warning when all callers have one address.
- With this setting, the total limit for failed signatures remains. A flood can delay the first contact of new
  instances. Friends with a known key keep working, as long as the server has the power for the checks.
- No limit counts the connections of one client. The service sees only the proxy, and the proxy files of the project have no such limit. The limits for
  each source address count calls. The firewall of the server can limit new connections, see [Proxies](proxies.md).
- The number of messages has a limit, because the caller holds the complete answer. Otherwise 8 MiB of image can be 8
  million messages of one byte, and each one needs memory.
- The 64 MiB limit of `services/common` stays for the internal interface only.
- The limits of the messages are a part of v1, see [Rules for the contract](#rules-for-the-contract). The other limits
  can change with a release.

### Time limits

| Call | Limit |
|---|---|
| Browser to gateway, for a visit | 35 seconds |
| Gateway to `federation`, for a visit | 32 seconds |
| `federation` to another instance: connect | 5 seconds |
| `federation` to another instance: load the document | 5 seconds |
| `ReadSharedLibrary`, one page | 30 seconds in total with the second try, 10 seconds between two messages. The sender ends a page after 10 seconds. |
| Complete visit | None. Each page has its own limits. |
| `ReadSharedCover` | 15 seconds in total |
| All other calls | 10 seconds |

A home server with an upload rate of 10 Mbit/s sends a page of 384 KiB in about 0.3 seconds. In a test with two complete instances in one
process, a visit of 50,000 books had 100 pages and took 8 seconds.

### Retries and delivery

- A page has one retry after `UNAVAILABLE` or an answer without a valid signature, when the time limit allows it. The first page also has
  one after `ABORTED`. The user can pull the lamp cord for another try.
- After `ABORTED` on a later page, the client starts the visit again, at most 3 times in all. See [The pages of a visit](#the-pages-of-a-visit).
- A connection gets no new call after a time limit or a transport error on it. HTTP/2 pings find a dead connection in 15 seconds: one ping
  after 10 seconds without data during a call, and 5 seconds for its answer. No ping goes out without a call. The server allows one ping in 5 seconds.
- The messages of a friendship go through a table of outgoing messages (an outbox) in the same transaction as the
  change of the record. A worker sends them.
- All messages of one account to one address keep their order, see [Messages and states](#messages-and-states). An
  `EndFriendship` removes the waiting messages of the same friendship before it.
- The delay after a failure is 1 minute, then twice as long each time, up to 6 hours, with a random part of 20%. The
  worker stops after 30 days.
- After five failures in a row, the instance counts as offline. The worker then sends one message as a test and keeps
  the other ones.
- Each call is idempotent through the `friendship_id`. [Messages and states](#messages-and-states) has no way back
  from `ENDED`.
- `ConfirmFriendship` stays in the outbox until a signed answer arrives, also when a read made the record `ACTIVE`.
- The outbox for a domain waits during a pause because of its key.
- Only a signed answer removes a message. `INSTANCE_NOT_ALLOWED` isn't final, because the other administrator can change
  the rule.

A lost `EndFriendship` isn't a risk: the instance that ended the friendship already refuses each read. The card of the
other user gets the mark "not available", and the user can remove it.

### Rejected

| Alternative | Reason |
|---|---|
| Only mutual TLS | Most reverse proxies end TLS. A self-hoster can't change that on a hosted proxy. |
| A signed envelope message around each request | It hides the types from gRPC tools, and a standard for this exists. |
| JWT for each request | It doesn't cover the message, or it needs an extra claim that is the same as `content-digest`. |
| Trust without a signature after a handshake | A session state between instances breaks after each restart. |

## A reachable endpoint

An instance needs a domain that its administrator owns (P-051), and other instances must reach port 443 of its endpoint.
There are two ways. The project documents both and has no software of its own for them (P-054). The other instances
don't see a difference.

| Way | Needs | Good for |
|---|---|---|
| 1. Direct | A public address: a port forward of 443 in the home router, or a server on the internet. A reverse proxy on the own domain. | Most self-hosters. Use it when it is possible. |
| 2. Through a tunnel | A small rented server with WireGuard or frp | Homes without a public IPv4 address, or with a router that nobody can configure |

### Way 1: direct

- The DNS record of the domain has the address of the home or of the server. A dynamic DNS client updates it when the
  address changes.
- The router sends port 443 to the reverse proxy. The proxy ends TLS and gets the certificate. For the settings of the
  proxy, see [Connection](#connection).
- Many providers share one IPv4 address between customers (CGNAT). Then a port forward doesn't work. An IPv6 address
  can work, but only for friends whose instance has IPv6 too.

### Way 2: a tunnel on a rented server

- The DNS record of the domain has the address of the rented server.
- The home opens the tunnel from inside, so the home router needs no change.
- The rented server forwards the TLS bytes of port 443 to the reverse proxy at home. It doesn't end TLS and has no
  certificate for the domain.
- The tunnel carries all HTTPS traffic of the domain. The reverse proxy at home decides which paths are public.

This project tested none of these tools. The guide covers the first two, and F15 tests them before the guide is
published.

| Tool | What its documentation says | Expected result | Who can read the traffic | Status |
|---|---|---|---|---|
| WireGuard and a TCP forward of port 443 | It is an IP tunnel, so it has no rule for HTTP/2 or gRPC. | Works, because the TLS bytes stay the same | Only the home | Untested, in the guide |
| [frp][frp] with a proxy of the type `tcp` or `https` | `tcp` forwards a port, and `https` selects the home by the domain. The document doesn't mention gRPC for them, and doesn't say clearly where TLS ends for `https`. | `tcp` works. `https` most likely works. | Only the home, when TLS ends there | Untested, in the guide |
| [Tailscale Funnel][ts-funnel] | The relay servers can't decrypt the data. Names are only under `ts.net`. The bandwidth has a limit. The page doesn't mention HTTP/2 or gRPC. The command line has [`--tcp`][ts-funnel-cli] for a TCP forward. | Possible. The own domain then has only the document, on a static web host, with the `ts.net` name as the `host`. | Only the home | Untested, not in the guide |
| [ngrok TLS endpoint][ngrok-tls] | Without termination, ngrok can't see the data. Own domains are possible. This mode needs a paid plan. | Most likely works | Only the home | Untested, not in the guide |
| [ngrok HTTP endpoint][ngrok-grpc] | gRPC works with `--app-protocol=http2`. ngrok ends TLS. | Works | The home and ngrok | Untested, not in the guide |
| Cloudflare Tunnel with a public host name | [gRPC isn't supported][cf-tunnel]. | Doesn't work | | Excluded by the documentation |

A tunnel can hide the address of the visitor's instance from the proxy at home. Then the limits for a source address
count all instances together. The PROXY protocol solves it: [frp][frp] can send it, and [Caddy][caddy-options] can
read it. With WireGuard, the TCP forward on the rented server must send it.

### What is public by default

Federation needs two paths. The Caddy file of the project opens only these paths on port 443:

| Path | Goes to |
|---|---|
| `/.well-known/art-library` | The gateway, port 8480 |
| `/artlibrary.federation.v1.*` | `federation`, port 8484 |
| All others | 404 |

- The web app has another port of the proxy, 8443, that the router or the tunnel doesn't forward. So it works in the
  home network and in a VPN. It uses the same certificate.
- The Caddy file writes no access log for `/artlibrary.federation.v1.SharedLibraryService/`. Such a log has the source
  address and the time of each visit (P-049). The guide says the same for other proxies.
- The proxy must not decide by the source address. Behind a tunnel, each request has a private address.
- The web app on port 443 is an opt-in with one setting. The guide lists the consequences: a public sign-in page, the
  mode `invite`, and strong passwords.
- **The first account comes before the exposure**, because it becomes the administrator (T-011), and the public log of
  certificates announces each new host in minutes. The guide has this order. The service enforces it too: without
  an account, the document returns 404 and port 8484 answers `UNAVAILABLE`.

### Domain and certificate

The reverse proxy at home has the certificate and its private key. The gateway serves the document. When the main domain
is a website on another server, that server has the document as a static file, and only the `host` in the document, for
example `books.b.example`, points to the home or to the tunnel.

| ACME challenge | Way 1 | Way 2 | Effort for the self-hoster |
|---|---|---|---|
| TLS-ALPN-01 | Works | Works in principle, because the challenge is a TLS connection on port 443. Untested. | None. Caddy uses it [by default][caddy-https]. **This is the recommended way.** |
| HTTP-01 | Works when port 80 is open | Only when the tunnel also forwards port 80 | A second port |
| DNS-01 | Works | Works without any connection to the home | A Caddy build with the plugin of the DNS provider, and an API token at home. Let's Encrypt [names the token as a risk][le-challenges]. |

With a tunnel, DNS points to a server outside the home. The operator of this server can ask for a certificate of the
domain and answer the challenge. With it, the operator can open the connections and read visits and requests. The
signatures prevent a change, but not the reading.

- The self-hoster rents the server, so the operator is the self-hoster and the hosting company. For a tunnel product,
  it is the company of the product.
- A CAA record in DNS makes this much harder. It allows only the ACME account of the home. Let's Encrypt
  [supports it][le-caa]:

  ```
  b.example. CAA 0 issue "letsencrypt.org;accounturi=https://acme-v02.api.letsencrypt.org/acme/acct/<account>"
  ```

  It allows only Let's Encrypt, so the proxy can't use another certificate authority as a fallback.
- The closest record wins. A record on `books.b.example` replaces the one on `b.example`. So check the host of the
  document and the host of the endpoint.
- The record isn't a guarantee. It works only with a certificate authority that follows it, with honest DNS answers, and
  not against a certificate from the time before the record.
- A static web host for the document has the certificate of this host and can replace the document. At the first
  contact, this gives a false key. Later, the pin protects.
- The DNS provider must not be the operator of the tunnel. Otherwise the operator can change the record.
- The public log of certificates shows an attempt.

### Self-test

The administrator starts the self-test in the settings drawer. Each check has a result and a text with the next step.

| Check | Finds |
|---|---|
| The domain has an address in DNS | A missing or old record |
| The document loads with HTTPS, without a redirect, and has the own domain and the current key | A wrong proxy rule, or an old static file |
| The certificate of the endpoint is valid for the `host` | A failed ACME challenge |
| The endpoint accepts HTTP/2 (ALPN `h2`) | A proxy or a tunnel with only HTTP/1.1 |
| A signed `GetCapabilities` to the own endpoint returns OK, with its trailers | A proxy that changes gRPC, or a path rule that goes to the gateway |
| A call of the internal interface through the public address fails | A wrong path rule that opens port 8483 |
| The source address of this call isn't the address of the proxy | Missing `FEDERATION_TRUSTED_PROXIES` or PROXY protocol |
| No other instance answered with `CLOCK_SKEW` in the last 24 hours | A wrong clock |
| A CAA record with an ACME account exists for the document host and for the endpoint host | A warning only. It matters for way 2 and for a static host. |
| The web app isn't on the public address, or the administrator opted in | A path rule that opens too much |

[F11](#f11-administrator-routes-and-self-test) has the results and the reasons of each check.

The calls go to the public address. Many home routers don't connect their own public address from inside. Then the test
says "Not checked from outside" and never "OK". It shows a command for a computer in another network. The project has
no service that checks from outside.

When the own domain has a private address inside the home network (split DNS), the result is "Your network answers
with a private address. The check from inside says nothing about the outside".

### Rejected

| Alternative | Reason |
|---|---|
| A relay, public or as software for self-hosters | P-054. WireGuard and frp do the same work, and the project would have to maintain a second service. |
| Names under a shared domain | P-051 |
| Contact without a reachable endpoint (hole punching, TURN) | It needs a central server for the first contact. |

## Reading the library of a friend

### Diagram 4a: a visit

```mermaid
sequenceDiagram
  actor U as Visitor
  participant A as Visitor's instance
  participant B as Owner's instance
  U->>A: Go through the door to a friend
  loop Each page, until a page has no token
    A->>B: ReadSharedLibrary with the token of the page before, signed
    Note over B: Checks the signature and the friendship, then the token
    Note over B: Removes hidden books, applies the switches for ratings, dates, reviews, wishlist, progress
    B-->>A: At most 500 books, signed. The first page also has the shelves.
    Note over A: Checks the signature of the answer and the values, stores nothing
    A-->>U: The page
  end
  Note over U: Puts the pages together: the room, read-only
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
  else The own catalog doesn't find the book
    A->>B: ReadSharedCover, signed, as in a visit
    B-->>A: Cover
    Note over A: Checks the image and builds it again
    Note over A: Creates an own manual edition from the text and the cover
  end
  Note over A: Adds the edition to the own wishlist
  A-->>U: The copy lies on my cart
  Note over B: Changes nothing
```

The copy is a new book of the visitor (P-047). It has no rating, review, opinion, or status of the friend.

### Calls

| Step | Call |
|---|---|
| 1 | The browser calls `GET /api/v1/friends/{friendId}/library?wing={wing}` on its gateway. |
| 2 | The gateway checks the session and calls `federation` with the account ID, the friend ID, and the wing. |
| 3 | `federation` checks its own record, then calls `ReadSharedLibrary` on the other instance. |
| 4 | The other `federation` checks the signature and the friendship. It gets the filtered items of one page from its `library` service and their records from its `catalog`. |
| 5 | The messages of the page return as a stream. The first `federation` checks the signature of the answer and the structure, and gives the page to the gateway. |
| 6 | The browser asks for the next page with `?page=`. `VisitApi.visit` in `shared/client` puts the pages together. |

### The pages of a visit

A library of any size comes in pages, so its size never stops a visit. A friend on the same instance has the same pages.

- **The order:** the items come in the order of the shelves, then the wishlist. A shelf has only its number of items. So the first page is
  small for each library, and an item can't be in two lists.
- **The size:** a page ends at the first of these limits: 384 KiB of items, 10 MiB of memory at the reader for the header and the items, 500 items, or
  2,500 reads. The contract allows 1 MiB and 14 MiB, so a later release can change the first two. One book with many long reviews continues on the
  next page.
- **The memory at the reader** is the estimate of `LibraryAnswerMemory.kt`. The sender counts with the same function (`PageMemory`). So no honest library
  makes a page that the reader refuses. The first item of a page always has a place, also when it is larger than the limits. The largest page of this kind has
  the largest header and the largest series: 1,032,017 bytes and 11.3 MB, 77% of what the reader accepts.
- **No state:** no service stores a visit. The next page needs only its token.
- **The token** has the place in the library, the version, and the sharing counter. The owner's instance encrypts it with AES-256-GCM. The key is
  only in memory. So after a restart, an open visit starts again. The token is bound to the owner, the domain and the name of the reader, the
  friendship, and the wing.
  The visitor's instance puts it into an own token, bound to the account, the friend, and the wing. That one also has the version and the counts, so a hostile
  instance can't mix two libraries.
- **A token gives no access.** Each page has the checks of the first one, and the friendship comes before the token. Without a friendship, the
  answer is the same for a valid token, a wrong one, and none.
- **One version:** all pages have the same `version`. A change that the friend can't see doesn't end a visit. After a visible change, the next page
  is `ABORTED`. The client then gets 409 `FRIEND_LIBRARY_CHANGED` and starts again, at most 3 times in all. Then the user sees this
  error.
- **Changes in the catalog:** the catalog has no counter. The token has the sum of the hashes of the editions that didn't leave yet. When an
  edition changed, the sum doesn't fit at the last page, and the visit starts again.
- **The end of a visit:** the visitor's side has limits for all pages together, `VisitLimits` in `shared/domain`. They follow the number of items
  in the first page. The token of the visitor's instance has the number of pages and their size. Above the size, the room is `TOO_LARGE`. An
  honest instance fills its pages, so too many small pages are an error of the other instance, and the friend is `OFFLINE`. The client checks the
  same limits, also for a friend on the same instance.
- **Old tokens:** a friend can keep a token and use it after a change of the owner. Then each use needs the complete outline again. These reads have
  their own limit for each friendship, and above it the answer is `RATE_LIMITED`. An honest visit needs one for each change.
- **Items without an edition:** the token has only the last item that the friend got. So a change of an item that the catalog doesn't
  have never ends a visit.
- **One wing:** a visit reads one wing, and the token is bound to it. Each page repeats the wing.
- **The client** checks that the pages belong together. It removes the place of an item with an unknown kind, and an item with the ID of an earlier one. Only the client sees all
  pages.

### Wings and kinds

A library has wings: the books, films with series, and games. By default, an instance has only the books. `wingsForFriends` in `library` is the only rule for
which wings a friend sees: none until the owner confirmed "What friends see", and then each opened wing that the owner didn't close (P-163). `AskedWing` in `remote/SharedWings.kt` only leaves out the ones that the
friend's instance doesn't know.

- **A closed wing** is an empty library with the name of the owner. The answer is the same for a wing that the owner closed, each wing before the
  owner confirmed "What friends see", a wing that the owner never opened, a wing that this instance doesn't have, a wing that no release has, and a request without a wing (P-046).
- **`wings` in the first page** has the wings that the friend can ask for, in the order of the rooms. An absent wing has no reason. The answer for a closed wing
  has the same list, so its owner can still show the others.
- **The features** of the reader in the request limit the wings and the kinds. Nobody trusts them: a false list shows only what the same friend can see
  with another release. The features are `wing-video` and `wing-games`. An instance names a feature only when the wing is open.
- **A page with content in a wing that `wings` doesn't have** is an error of the other instance, and the friend is `OFFLINE`. So the client can trust
  `wings`: a room that isn't in the list is empty.
- **The records** are in `film`, `series`, and `game` of `SharedItem`. A record of another wing than the asked one counts as an unknown kind.
- **The client** gets the list with each visit (`VisitedLibrary.wings`). `VisitedLibrary.isThere` is false for a room that isn't in it, and nothing tells why.
- **An unknown kind** is an item without a known `record`. The reader's `federation` counts it for the structure and removes its data. The client
  gets only its place (`unknown_items`) and removes it too. No text and no log has a number of removed items.

The reader's instance doesn't trust the content:

- It checks the answer against the limits of v1 in the contract, and not against `shared/domain`, because the two
  instances can have different releases.
- It rejects the page only for an error in the structure: a size, an ID that exists two times in the page, or a count or a version that
  doesn't fit the pages before. For a wrong single value, it uses a fallback, for example a cut text or no date.
  A rating outside 4 to 40 quarters becomes no rating. An opinion without a valid value and an opinion of an item on the cart become no
  opinion.
  The comments in `shared_library.proto` have the list.
- It removes control characters, characters that change the text direction, and characters that nobody sees from all texts. A review keeps its
  line breaks. The rule is in `CleanText.kt` of `services/common`.
- The two joiners (U+200C, U+200D) and the emoji selector (U+FE0F) stay where they change the form of the text: between two Arabic letters
  that would join, after a virama of an Indic script, and in an emoji. Everywhere else, the rule removes them.
- The same rule applies to each display name before a friend sees it: in a friend request, in a confirmation, and for a user of the own
  instance. A name without a visible character becomes the user name.
- Wherever the app shows a name from another instance, it also shows the complete address with the domain in the form with A-labels
  (`xn--...`), as the service returns it. The app never shows a decoded form alone.
- The app shows all texts as text and never as HTML or as a link.

### Hidden data

The rules P-042, P-043, and P-044 apply before the data leaves the instance of the owner. The filter is in the
`library` service of the owner:

1. `library` reads the library of the owner in one transaction.
2. It removes the hidden items from the shelves, the cart, and the list of items. An item in the crate isn't in one of these lists, and it goes away
   with the same condition (`itemsForFriends` in `library`). This is the only place of the rule.
3. It removes each fact whose switch is off, and the cart: see [What a friend gets](#what-a-friend-gets). The switches for the ratings and the reviews
   also apply to the opinions. An opinion without a value that is left goes away.
4. It keeps only the custom statuses that a visible item has.
5. It returns the type `SharedLibrary`. This type has no field for "hidden", a stored position on a shelf, or a revision. So
   `federation` can't send these data by mistake. The answer also has a hash of the `SharedLibrary`. `federation` adds
   the editions and makes the `version` for the friend from this hash and the editions.

**Positions.** The answer has no position numbers. A shelf is a list of visible items, and the index in the list is the
position. The owner has books at the positions 0, 1, 2, 3, and the book at 1 is hidden: the visitor gets three
books at 0, 1, 2. The app of the visitor computes the boards of a shelf from these books. The number of boards that the
owner has isn't in the answer.

**Trays of the wishlist (P-243).** A thing on the reading wheel stays on its tray, so the wheel of the owner has gaps. A friend sees the same gaps: each visible item of the wishlist has
the number of its tray (`SharedItem.tray`). A gap is a number that no item has, and the answer adds nothing about it. The answer is the same, byte for byte, when the owner hides an item
and when the owner takes it away. A friend can guess that a gap has a hidden item, and nothing confirms it. An instance with an older release sends no numbers. Then the app of the visitor
fills the trays without gaps.

| Possible leak | Rule |
|---|---|
| Number of items | `item_count` is the number of visible items. |
| Gap, position, size of a shelf | Only the list of visible items. No stored position and no number of boards. |
| Gap on the wheel of the wishlist | Visible (P-243). The number of a tray is only in a visible item. A tray without one isn't in the answer: no number, no mark, and no reason. After the last visible item, nothing tells that there are more trays. |
| Shelf with only hidden items | The same as an empty shelf. Its name is visible, and the settings text says so. |
| Revision | Not in the answer. `version` is a hash of the visible data, so a change of a hidden book doesn't change it. |
| Custom status that only a hidden item has | Not in the answer |
| Edition or cover of a hidden item | The edition is only inside a visible item. The cover returns the same `NOT_FOUND` as an unknown item. |
| Error for a library that is too large | The limit counts only the visible data. It applies to a friend on the same instance too. |
| Stack with a hidden item | A pose for each item, without the ID of the stack. Without the hidden item, the stack has no gap. |
| Closed room | The same answer as for a room that the owner never opened. Its sharing counter is always 0, and the one of an open room never is. |
| Owner who didn't confirm "What friends see" | The same answer as for an owner who closed all rooms. The confirmation raises the counters of all rooms, so a friend gets the open rooms at the next visit. |
| Item with a record that the catalog doesn't have | Absent everywhere, as a hidden item. A visit logs nothing about it (P-049). The gateway logs an error when the owner loads the own library. |
| Order of the items in the batches | The order of the visible lists, not the order in the database |
| Time when an item was added | Not in the answer |

**A book in the crate** (P-116) is hidden data for each friend and each instance, also when it isn't marked as hidden:

| A friend | Answer |
|---|---|
| Visits the room | The book isn't there: no gap on a shelf, no number, and no custom status that only this book has. A book from the wishlist leaves the gap of a book that the owner took away (P-243). |
| Has a visit open when the owner puts the book into the crate | The next page ends the visit, as for each visible change. The app starts it again, and the book is gone. |
| Asks for its cover, or copies it | `NOT_FOUND` with the same text and the same query as for a hidden, a deleted, and an unknown book (P-046). A copy that runs goes on without the cover. |
| Visits when the owner takes the book back | The same bytes as before the crate |
| Visits before and after the owner empties the crate | No difference at all: no byte, version, size, or comparison |

`SharedLibraryPropertyTest`, `CrateTest`, `VisitApiSuite`, `CratePrivacyTest`, and `TwoInstancesTest` check these rules.

What stays visible:

- A friend who saw a book before the owner hid it or put it into the crate can notice that it is gone.
- With the dates off, the order of the reads and their number stay visible.
- With the dates, the ratings, or the reviews off, a hidden value looks the same as a missing one.

`library` has a counter for each wing of an account. It increases with each change of the wing, of the switches, of the display
name, and of the rooms (a new one, a closed one, an open one, their order), also when a friend can't see the change. A change of the private notes, rubbing a crossed-out line out, and emptying the crate are the only exceptions: see below. `federation` reads the state of the friendship and this counter
(`GetSharingCounter`) before a page leaves and before its signature. After a change of the counter, it filters the library again and compares the
`version` of the visible data:

- The `version` is the same: the visit continues.
- The `version` is different: the page ends with `ABORTED`. For a friend on the same instance, the answer is `closed` with the reason `CHANGED`.

So `ABORTED` never shows a change that the friend can't see, for example a new book that the owner hid at once. The counter
is only in the encrypted token.

The counter must not increase only for the switches and the hidden books (T-092). Otherwise the owner adds a visible book,
and the visit ends only when the owner also changes a hidden book. The end then shows that something hidden changed. A
visit would also continue after the owner removed a book or deleted a read.

A change of the private notes doesn't increase the counter (T-104). No friend can ever see a private note, so the counter has no use for it. A new
value costs a comparison, and a friend can notice the comparisons by their limit and their time. So the owner saves, changes, or deletes a note
without any effect that a friend can find: no other byte, version, size, limit, or comparison.

Rubbing a crossed-out line out doesn't increase it either. The line left the view of the friends when the owner crossed it out, and that step increased
the counter. The same holds for a crossed-out private note, which no step of its life shows to a friend.

Emptying the crate doesn't increase the counter for the same reason. The books left the view of the friends when they went into the crate, and that step
increased the counter. With a second increase, a friend could learn at which time the owner deleted something for good.

These tests are a condition for the release:

- A test reads one library two times: first with some hidden items, then after these items are deleted. The two answers
  must be equal byte for byte.
- A test makes an invisible change between two pages: the owner adds a book and hides it. The visit must continue, and its pages must be equal to
  the pages without the change.

### Covers

A cover goes through the instance of the reader. The browser never contacts another instance:

- The friend's instance doesn't get the IP address or the cookies of the visitor.
- The page policy stays "images only from the gateway".

Steps:

1. The browser calls `GET /api/v1/friends/{friendId}/items/{itemId}/cover` with a `size`, as for the own covers.
2. The gateway checks the session, and `federation` checks that this account has the friendship.
3. `federation` always calls `ReadSharedCover`, also when the own catalog has the same image. The friend's instance
   checks the friendship and the visibility of the item.
4. `federation` holds the complete image. It checks the signature of the answer, the JPEG format, and the size in the
   JPEG header (at most 2,000 × 2,000). It writes a new file with only the parts of the picture. Then it sends the file to the browser.

- A shortcut through the own catalog is rejected. The friend's instance could offer chosen images and see which ones
  nobody asks for. So it could learn which books or private photos the visitor's instance has.
- The contract has no hash of a cover, and the browser gets none. The route `GET /covers/{key}` of the own catalog has a
  cache time of one year and no check of a friendship, so a cover of a friend must never go through it.
- The service doesn't decode the image. The decoder of the JDK is native code, and this service has the key of the instance. The browser
  decodes the image in a sandbox.
- The new file has only the tables, the frame, and the scans. Exif data, color profiles, comments, a second image, and data after the
  end are gone. A picture with more than 100 scans is rejected, because a small file can then need minutes in the browser.
- An image that is larger than the requested size counts as a fallback, so the browser keeps it for only 60 seconds.
- Two friends on one instance use the same friends route.
- The friend's instance sees which covers the visitor opens. The design can't avoid this without a load of all covers.

The room draws the spines from `dominant_colors`. So a visit loads a cover only when the visitor looks at a book, and
not 2,000 covers. The scene asks for the `small` or `medium` size when this is enough, so a home connection carries
less data.

A signed address for the browser is rejected: it shows the visitor to the friend's instance, and it works for everyone
who has the address.

### Copy to the own wishlist

A visitor can put a copy of a visible book on the own cart (P-047). The app already has the data of the edition from the
visit. The own catalog goes first. When it doesn't find the book, the copy has the text and the cover that the friend shows (P-060).
The contract between instances needs no new call:

| The friend's edition has | Steps on the own instance |
|---|---|
| A key of Open Library or Google Books | `POST /books/import` with the key. The result counts only when it is the same book, see below. Then `POST /library/items` for the cart. With another book, the next row applies. |
| A key, but the own instance doesn't have this source or doesn't find the key, and an ISBN | `GET /books/lookup` with the ISBN, then the cart |
| No key (a manual edition), and an ISBN | `GET /books/lookup`. The result counts only when it is the same book, see below. Otherwise the manual copy. |
| Nothing that the own catalog finds | The manual copy: `POST /friends/{friendId}/items/{itemId}/cover/copy` when the friend shows a cover, `POST /books/manual` with the text and the new cover, then the cart |

- `WishlistCopy` in `shared/client` has these steps.
- The manual copy omits each optional value that the own rules reject, for example a number of pages above the own limit or an
  ISBN with a wrong check digit. It cuts a title above the own limit. The visitor can't correct a value of a friend.
- A hostile library can show one book and have the key of another one. So the title of the result must be equal without case and
  punctuation, and one word of an author must be equal when both editions have authors.
- A source that the instance doesn't have is `SOURCE_NOT_CONFIGURED` and counts as "not found". So a book with only a Google Books key
  becomes a manual copy on an instance without an API key.
- When the own catalog finds the book, the edition and the cover come from the public source, not from the friend.
- The item is new. The status, the format, the reads, and the opinion of the friend aren't in the copy.
- The visitor's instance makes at most two reads of one cover at the owner's instance. No message says that they are for a copy.
- The copy stays after the friendship ends, because it is data of the visitor. This is the only data that stays.

The manual copy:

| Part | Copied | Consequence for the privacy |
|---|---|---|
| Title, subtitle, authors, publisher, date, pages, language, size, ISBN | Yes, into a new manual edition that belongs to the visitor | The visitor could type the same text. `catalog` cleans the text of each manual edition with the rule for names (T-101). The owner needs a note next to the switch for hidden books: "A friend can copy the text and the cover of a book that you show". The web app doesn't have it yet (D-F17-4). |
| Cover | Yes (P-060) | The cover can be a private photo. The copy stays after the end of the friendship, and the owner can't remove it. The visitor could also save the picture from the screen. The owner can hide the book. |
| The name of the owner or a link to the original | No | A book on the cart never shows who has it. |

A manual edition of the friend is visible only as part of a visible item. The answer has no ID of the edition and no
creator.

Failures:

| Case | Result |
|---|---|
| The visitor has the edition already | Nothing changes. The cart sign shows "You have this book". |
| The visitor has the edition in the own crate | Nothing changes. The sign shows "You have this book. It is in the crate." |
| The visitor has a manual edition with the same title, authors, and ISBN | The same. The app compares before it creates one, so a second copy doesn't make a second book. |
| The public source isn't available | Nothing changes, and the sign shows "Try again later". The app doesn't make a manual copy, because the real edition would be a second book later. |
| The friend shows a cover, and the copy of the cover fails | The copy has no cover, and `CopyResult.Added.isCoverMissing` is true. The book gets a generated look, and the visitor can upload a cover. |
| The own catalog finds the book after the copy | Nothing changes by itself: the copy is a book of the visitor (P-037). It has the same title, authors, and ISBN, so a second copy is "already in the library". |
| The edition exists, but the step for the cart fails | The app keeps the ID of the edition and repeats only this step after a reload of the own library. "Already in the library" then counts as a success. An edition without an item stays in the catalog, as today for adding a book. |
| The friendship ends during the copy | The copy finishes. A cover that isn't complete is missing. |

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
2. Each call of the friend that starts after this moment gets `NOT_FRIENDS`. The own instance doesn't need the other
   instance for this.
3. The owner's instance checks each page before it leaves and before its signature. A page without this signature has no effect. Between two
   instances the page ends with `NOT_FOUND`, and inside one instance with `closed` and `NOT_FRIENDS`. The reason is the same for a removal
   and a block. The pages that already arrived stay visible until the client gets this answer.
4. A room that is open on the screen of the friend stays visible until the app asks again. The app asks at least every
   5 minutes and when the window gets the focus. The request has the version of the room that the app has, so an
   unchanged room costs one small message. `VisitRefresh` in `shared/client` has the times.
5. The room closes when the answer is `NOT_FRIENDS` or `FRIENDSHIP_PAUSED`. It also closes when the app can't get a
   valid answer: after a failure it asks again after 30 seconds, and after the second failure the visitor returns
   home. So a room is never open for more than 6 minutes without a confirmation, also when one instance is offline.
   Each page of a visit is a confirmation.
6. A cover in the cache of the browser stays for at most 15 minutes, or until the user signs out.

The same rules apply when the owner hides a book or changes a switch. The visit then has no
next page, because the owner's instance checks the switches again. A page on its way can still have the old data.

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
| A higher limit for a value | Only with a feature name. The sender uses it only when the other side has the feature. |
| A lower limit, or a new required field | No |
| The removal, the new type, or a new meaning of a field | No |
| The reuse of a field number or name | No. A removed field in a later version gets `reserved`. |

**Limits.** The comments in the contract have the limits of v1. They are frozen with the first release and are
separate from `shared/domain`. When an instance allows longer reviews later, it cuts them for a friend's instance
without the feature. `buf breaking` can't see a changed limit. So a test has the limits as fixed numbers and sends the
largest valid answer of v1 to the current reader.

**Unknown values.** Each enum and each `oneof` in an answer has a fallback, so a newer instance can add a value:

| Unknown value | An older reader shows |
|---|---|
| Status | The book without a ribbon |
| Format | No format |
| Source of an edition | An edition without a source key |
| Kind of an item (`record`) | Nothing. The shelf has one item less. |
| Wing in a request | An empty library, as for each closed wing |
| Wing in `wings` | Nothing |
| Cover size in a request | The large image |
| Part of a stream | Nothing. The message counts for the signature. |
| Reason | The meaning of the gRPC status |

**The check of the contract:**

- Before the first release with federation, a test in `proto` is enough. It compares all calls, fields, types, and numbers
  with the table in `proto/src/test/resources/federation/v1.txt`. No other instance depends on the contract yet. A change of
  an existing line needs an entry in the decision log. A new line doesn't need one.
- The first release adds `buf breaking` with the category `WIRE_JSON` to CI. It compares the contract with the descriptor
  of the last release. The [documentation][buf-breaking] recommends this level as the minimum. The image of `federation` has
  the descriptor in `contract/descriptor.binpb`, so each release has it.
- The table stays after that, because it finds a changed line without the files of a release.
- `artlibrary.friends.v1`, `artlibrary.library.v1`, and `artlibrary.catalog.v1` have no such check. Their callers are in the same
  release. The rule "only add" still applies, because the services of a cluster don't restart at the same moment.
- CI also runs the last two published images against the current build in both directions.
- The document, the signature profile, and the text of the response signature are part of the contract. The names
  `version: 1` and `artlibrary-federation-v1` change only with an incompatible change.

### Negotiation

1. The document lists the protocol packages. The caller uses the newest one that both sides have.
2. `GetCapabilities` lists the optional features. The caller doesn't use a feature that isn't in the list.
   `ReadSharedLibrary` also has the features of the reader, because the answer depends on them.
3. `UNIMPLEMENTED` means the same as a missing feature.

No code compares release numbers. A hostile or changed release number has no effect.

The first feature is `friend-invites`. `wing-video` and `wing-games` come with their wings. A later one is `room-design`.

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
> - A friendship survives an update, a restart, a new IP address, a new endpoint, a new tunnel, and a key
>   rotation.
> - A friendship doesn't survive a new domain. A lost key needs a confirmation from each friend.
> - An instance that is offline for up to 30 days loses no friendship message.
> - The hosted instance uses the same contract, the same limits, and the same rules as your instance.

## Threats

| Threat | Mitigation | What remains |
|---|---|---|
| **Malicious instance** asks for foreign data | Each read needs an active friendship with this instance. The covers go by item. | It can act as each of its own users and store what they can see. |
| Malicious instance sends hostile data | Limits, checks of the structure, fallbacks for single values, text only | A book list with false data. It is the library of that instance. |
| Malicious instance has a library without an end, or changes it all the time | At most 200,000 items, a limit for each page, limits for the number and the size of all pages together, and 3 starts of a visit. No service stores a visit. | The browser of the visitor holds up to 104 million characters until the user leaves the room. |
| Malicious instance answers slowly, or stops in a page | A time limit for each page, its own share of the memory, and pings on the connection | The visits to this instance fail. |
| A friend measures the time of each page to find changes of hidden books | The bytes are the same with and without the change. | After a change that the friend can't see, the next page takes longer, because the service compares the version again. The friend learns that something changed at this time, and not what. |
| A friend repeats an old token to find changes of hidden books, or to load the server | 30 comparisons in 10 minutes for each friendship | `RATE_LIMITED` shows that the owner changed something, as the time already does. 30 comparisons cost as much as 30 first pages. |
| A friend asks again and again for the first page of a large library | 30 first pages in 10 minutes, and 4 reads of `library` at the same time | One first page of 200,000 items costs about 1 second of the database. |
| Malicious instance selects internal addresses (SSRF) | The rules in [Safe connections](#safe-connections) | Requests to public addresses |
| Malicious instance looks for books or photos of a visitor | Each cover comes from the owner's instance. The contract has no hash. | It sees which of its covers a visitor opens. |
| Stranger looks for contacts between instances with forged requests | One general answer with equal work, and no load inside a call | A very precise measurement of time. The required test limits it, on an idle and on a full server. |
| **Malicious user on an honest instance** | The limit of 20 requests in 1 day, a block of the address or of the domain, no text in a request. The administrator can stop federation for one account (P-052). | A display name with an insult, or one that looks like another name. The app always shows the address too. |
| **Network attacker** | TLS, the signature, the nonce, the destination | The two domains and the time |
| Attacker with control of DNS or a false certificate | The pin with signatures in both directions, and the recheck over 6 hours. The CAA record makes a false certificate harder. | The attacker can read visits and requests, but can't change them. A new endpoint needs a signature, so it gets no call. At the first contact by address, the attacker can give a false key. Friends can compare the key ID in the settings drawer. |
| **False certificate for the domain of an invite link**: the attacker makes the loads of the document fail, and sends an own request from the address in the link | The key in the link. Without it, the own request doesn't go out, and a request from the address is only a letter. A link never accepts such a letter. | The attacker gets a letter with the expected address in the mail slot. The letter doesn't say that a link has another key. A user who accepts it trusts the false key, as at the first contact by address. |
| **Static web host** of the document, or a cache in front of it | The pin, and old lists are ignored. The key signs the endpoints, and nobody calls an endpoint without this signature. | At the first contact, the host can give a false key with an own endpoint. It can stop new contacts, end a request with a valid invite link when it shows a document without the key for 1 hour, and hold the messages of all friends as long as it shows a false endpoint. It can show an old document with the same key and an older endpoint. With a false key, it can pause the visits for the recheck of 6 hours. The visitor sees that the own instance checks the lock. No data leaves in this time. |
| TLS proxy of a third party | Signatures in both directions: it can't change a call without notice | It reads all visits and requests. A tunnel that carries TLS bytes avoids it. |
| **Operator of a tunnel or of a rented server** in front of a home instance | TLS ends at home. The CAA record makes a false certificate harder. Signatures in both directions. | Refused service, and data about contacts. With a false certificate, the operator can read visits and requests. |
| Friend copies a book | Only a visible book. A note next to the switch for hidden books must tell the owner, and it doesn't exist yet (D-F17-4). | The text and the cover stay with the friend. |
| Hostile friend plants an edition in the catalog of the visitor | The copy is a manual edition of the visitor. The search and the lookup never return a manual edition, and only its creator can change it. A key or an ISBN with another title or other authors doesn't count. | The visitor has a book with false data on the own cart, and can remove it. |
| Hostile friend sends a dangerous picture as a cover | The cover comes only from the signed call to the pinned instance, and never from an address in an answer. `federation` builds the JPEG again. Then `catalog` checks it as an upload: 2 MiB, 40 million pixels, 100 scans, 8 seconds. It stores only an image that it wrote itself. | An error in the JPEG decoder of the JDK, as for each upload |
| Sender uses an invite link with a wrong key to look for a user or for a decision of the recipient | The [notice](#the-notice-about-a-wrong-key) depends only on the link and on two loads of the public document. | None |
| Person with a revoked link tests if it was valid | The revoked link is deleted, so it is an unknown code: the same answer and the same work | None |
| **Compromised instance key** | Rotation, and the domain as a second proof | Requests and answers of the thief until the peers know the new key, at most 24 hours. A signed `EndFriendship` of the thief ends friendships for good. |
| Compromised server | None | The attacker has everything that the instance has. |
| **New owner of a domain** | The key pin pauses the friendships after the recheck. The new key can't end or confirm a friendship, and the outbox waits. | New friendships are possible with the new owner. The app shows "New lock" for a known address. |
| **Spam friend requests** | Limits for each registrable domain, places for each domain in the list, no free text, a block of a domain, the allowlist mode, one quiet place in the room without a sound. An invite link works when the list is full. | A stranger with many registrable domains can send single requests and fill the list. |
| Look-alike domain, or a forwarded invite link | The complete address with A-labels, the text "This person will see your library", one use, and a letter to the maker | A user who doesn't read the address |
| **Enumeration of users** | The same answer before the lookup, and the same work after it, also with many earlier requests. The answers to reads, the stored key of the other instance, and the loads of its document don't depend on a request that no user agreed to. No user in the document, no WebFinger. | A user sees the acceptance of a request. With open registration and a public web app, the registration shows used names. |
| **Denial of service** | Cheap checks first, limits, few streams at the same time, separate ports, and a separate thread pool for own users. Reserved capacity for known instances after a valid signature. | A large attack on the network of a home server. A tunnel on a rented server hides its address. |
| Attack on others through this service | One document for each domain with a cache, limits for unknown domains | 30 small requests in 1 minute to domains that a stranger selects |

Out of scope:

- Protection of a library against the administrator of the own instance or of a friend's instance. This includes a
  record of the visits: the app doesn't show visits, but an administrator can change the software.
- Protection against a friend who copies the screen or the data.
- Anonymity against network observers.
- Proof that a review or a rating is true.
- A move of an account between instances.

## Operations

### Configuration

| Variable | Default | Used by |
|---|---|---|
| `FEDERATION_DOMAIN` | None, federation is off | federation |
| `FEDERATION_MODE`: `off`, `open`, or `allowlist` | `off`. Only for the first start with a domain. | federation |
| `FEDERATION_PUBLIC_ENDPOINT` | `<FEDERATION_DOMAIN>:443` | federation |
| `FEDERATION_KEY_FILE` | `./data/federation/instance.key` | federation |
| `FEDERATION_TRUSTED_PROXIES` | None. A list of addresses and networks. The largest network has the prefix `/8` for IPv4 and `/16` for IPv6, as for the gateway. | federation |
| `FEDERATION_SOURCE_LIMITS` | `on` | federation |
| `FEDERATION_ALLOW_PRIVATE_ADDRESSES` | `false`. For tests and for a private network. | federation |
| `WEB_APP_PUBLIC` | `false`. With `true`, the web app is on the public address on purpose. It only changes the result of the self-test. The files in `deploy/proxies` read it too. | federation |
| `FEDERATION_CA_FILE` | None. One more certificate authority for tests and private networks. | federation |
| `FEDERATION_GRPC_HOST`, `FEDERATION_GRPC_PORT` | `127.0.0.1`, `8483`. `compose.server.yaml` sets a name that exists only in the default network, so the proxy can't reach the port. | federation |
| `FEDERATION_EXTERNAL_HOST`, `FEDERATION_EXTERNAL_PORT` | `127.0.0.1`, `8484` | federation |
| `FEDERATION_DB_URL`, `FEDERATION_DB_USER`, `FEDERATION_DB_PASSWORD` | As for the other services | federation |
| `FEDERATION_ADDRESS` | `127.0.0.1:8483` | gateway |

The mode, the block list, and the allowlist are in the database. The administrator changes them in the settings drawer
without a restart.

### What the administrator sees

- The own address, the key ID, and a copy button for the document.
- The [self-test](#self-test) with its results.
- For each known instance: the domain, "reachable" or "not reachable", the last error with its day, and the state of the key.
  A known instance is a domain with an active or paused friendship of some account. The list has no user names, no number
  of friendships (P-052), and no time of a contact. At home, the owner is often the administrator. A time of the last
  contact would show when a friend visited, and P-049 forbids this.
- "Reachable" comes only from calls of the own instance that no visit caused. Otherwise a change shows the time of a visit.
- The accounts, each with a switch for federation.
- The block list, the allowlist, and the rotation of the key.

### Logs and metrics

[Observability](observability.md#own-metrics) has the names. `METRIC_LABELS` in `services/common` is the list of labels that the export lets through,
so a new metric needs its labels there.

| Metric | Labels |
|---|---|
| Calls between instances: number and time | Direction, call, status, reason |
| Rejected signatures | Step of the check |
| Calls that a limit stopped | Limit |
| The used part of the store for nonces | |
| Outgoing messages: waiting, and the age of the oldest | |
| Friendships with other instances | State, and the cause of a pause |
| Loads of documents | Cause, result |

- A domain or a host isn't a label, because a stranger can create any number of them. The libraries for telemetry add the
  header `:authority` and the host of a friend. The service hides both, also in the traces.
- A log line has the call, the status, and the trace ID. The domain of another instance is only in the line about a rejected
  signature. The settings show the domains with an error. A log line doesn't have user names, friendship IDs, titles, or signatures.
- An exception in the log has its class and the SQL state, and no message of the database. PostgreSQL writes the values of the row into
  it. Only an exception with `SafeMessage` shows its text.
- The metric for calls has no domain. But on an instance with one friend, the number of read calls shows the visits of this
  friend. An administrator who is the owner can see it. The settings text says so.
- A trace ends at the border of the instance. The service doesn't send `traceparent` to another instance and ignores a
  received one.

### Health

- The service is ready when it reaches its database.
- With a missing or different key file, the service doesn't start.
- An offline peer or tunnel doesn't change the readiness. A restart doesn't repair them.
- The gateway stays ready when `federation` isn't available. The own library works, and only the friends routes
  return 503.

### Backup and restore

A backup has three parts: the databases, the cover files, and the key file. During a rotation, the key has two files. A backup without
the key file loses the identity. [Backup, restore, and upgrade](backup.md) is the guide, and [F12](#f12-backup-restore-new-identity-and-upgrade)
has the implementation.

| Case | What happens | What the guide says |
|---|---|---|
| Restore of all parts | The friendships work. | A friendship that ended after the backup is active again on this side. The other side answers `NOT_FRIENDS`, but it can read when its record is still there. Check the address book after a restore. |
| Restore without the key file | `federation` doesn't start. | Find the file, or make a new identity. Then each friend must confirm the new key. |
| Restore of a key file from before a rotation | `federation` doesn't start, because the public key is different. | The same |
| Restore of a database from before a rotation, with the new key file | `federation` doesn't start. | The command `accept-key` stores the public key of the file after a check that the key of the database signed the way to it in the published document. When this instance makes its document itself, nobody has the document while the service is stopped. Then the administrator confirms the key ID. |
| Restore of all parts from before a rotation | `federation` starts. The friends reject the replaced key for good. | Look for a newer key file and use `accept-key`. Without one, a new identity. |

### One process for one database

`federation` keeps its key, its rules, and its limits in memory, so a second process on the same database would work with old values.

- At the start, before the migration, the service takes an advisory lock of Postgres on its own connection. It waits at most 10 seconds for it. Then it
  stops with the message "Another process of `federation` already uses the database".
- The lock ends with the connection. Every 10 seconds, the service checks it and takes it again. When the database doesn't answer, the service waits.
- When another process has the lock then, this process writes an error and stops. Otherwise it could keep the mode `open` or an old block list after a
  change through the other process, or sign with a replaced key. The container `federation` ends with the code 1. The restart rule starts it again,
  and it waits for the lock. In `all-in-one`, only `federation` stops, as with a wrong key: port 8484 closes, the own library works, and the friends
  come back after a restart of the container.
- The commands `new-identity`, `accept-key`, and `cancel-rotation` take the same lock.

### Upgrade of an existing instance

- After the update from milestone 1, federation is off, and nothing is visible to others. A new container needs one more
  database, a role, and a volume for the key.
- Each user of the old version sees a letter one time: friends exist now, what they see, and where the switches are.

### Test with two local instances

`deploy/two-instances-test.sh` starts two instances with the files for a real server, and removes them. CI runs it in its own job.

| Compose project | Role |
|---|---|
| `…-a` | `a.test` with one container for each service |
| `…-b` | `b.test` with one container for all services, and with the web app on the public address |
| `…-net` | The network between them, and a DNS server that knows only these two names |

- Each instance has its own reverse proxy: an instance never calls its own public address, so one proxy for both doesn't work.
- Both instances have the rooms for films and games. The script visits them, closes one, and compares it with a room that doesn't exist.
- `--b-from DIRECTORY` builds `b.test` from another checkout, for example a worktree with an older commit. So two releases visit each other.
  It ran with the release before M7 as `b.test`: the books of both sides arrive, and the rooms for films and games of `b.test` are open and empty. The
  older release treats a film as an item without a record, so it sends nothing of it.
- The script makes a certificate authority and deletes its key at once. Only the containers of the test trust it, with `FEDERATION_CA_FILE`.
- The network is private, so both instances have `FEDERATION_ALLOW_PRIVATE_ADDRESSES=true`.
- The option `--proxy` selects Caddy, nginx, or Traefik.
- A test in `services/all-in-one` starts two instances in one process with a fake document source. It needs no Docker.

## Changes in the existing services

| Part | Change |
|---|---|
| `federation` (new) | All of this document. Database `federation`. |
| `library` | A counter in each wing for the changes of everything that a friend can see or that is hidden. `AccountService.FindAccount` by user name or ID, for `federation` only. `AccountService.ListAccounts` for the administrator. New `SharingService`: `GetSharedOutline`, `GetSharedItems`, `GetSharedItem`, `GetSharingCounter`, `GetSharingSettings`, `UpdateSharingSettings`, and `SetItemHidden`, which returns a `LibraryChange`. `Item.hidden`. |
| `catalog` | `ImportEdition` has its own error for a source that the instance doesn't have. `GetEditions`, `ReadCover`, and `UploadCover` have no change. |
| `gateway` | The [routes](architecture.md#friends-and-visits), the document, and the administrator routes. `federation` isn't part of its readiness. |
| `services/common` | The server and the client for other instances, with signatures, limits, and TLS. The policy of the verifier, and the check of the address. |
| `services/all-in-one` | It starts five services. |
| `shared/api`, `shared/client` | The types for friends and the visited library, view models for friends and for a visit |
| `web` | The room of a friend, the object for friends, the switches |
| `deploy` | The image, the database role, the files for a server and for three proxies, the test with two instances |

Tables in the `federation` database:

| Table | Holds |
|---|---|
| `instance` | The own domain, the mode, the public key, the list of own keys, and the time of the confirmed backup |
| `replaced_key` | Each own public key that ended for good. No command clears it. |
| `peer` | Domain, registrable domain, pinned list of keys, unproven key with the times of the recheck, endpoints, features, reachable or not, last error |
| `peer_rule` | Domain pattern, block or allow |
| `account_rule` | Accounts with federation turned off |
| `friendship` | ID, superseded ID, key of the other instance, waiting new ID, account, own user name, friend user name, friend domain (null for the own instance), display name, state, pause, mark "not available", times. A unique index allows one live record for an account and an address. |
| `user_block` | Account, address or domain |
| `friend_invite` | ID, account, key made from the code (absent after the use), last characters of the code, times of the start, the use, and the expiry |
| `inbox` | Friend requests and ends that the service accepted and didn't process yet, in their order for each pair, with the registrable domain of the sender |
| `outbox` | Account, address, order, friendship ID, message, next try, number of tries |

The registrable domain counts the waiting requests of one sender, and its messages in the inbox.

Two friends on one instance have two rows in `friendship`, one for each account. One transaction changes both.

The routes of the gateway are in [HTTP API](architecture.md#friends-and-visits). The copy to the own wishlist has one own route, for the cover.

### The door and the visit

The administrator part is the keeper's side of the front desk: the modes, the lists, the account switches, the state of
the key, the backup, and the self-test. See [The administration in the room](admin-room.md).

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
- When a friend's instance doesn't confirm the friendship during a visit, the camera returns home. After a signed end,
  the card is gone from the address book. After `NOT_FRIENDS`, the card stays with the mark "not available".
- A new lock is a letter from the door: "The library of this friend has a new lock", with the two key IDs. The API has no letter
  for it: the app draws one for each friend and each sent request with a `newLock`. The confirmation has the key ID that the
  user saw, so the user never confirms a key that arrived later.
- A declined request has no object. To change the mind, the user writes the address on an empty card.
- The five switches and one box for each room are on the card "What friends see". A reader with only books doesn't have the switch for the progress there.
  The switch for a hidden book is on the open book.

## Delivery plan

Each package ends with a review and a green CI run. Each one can be tested without the next one. The names have an `F`,
so they differ from the maintenance rounds `M1` and `M2`.

| ID | Work package | Depends on | Test |
|---|---|---|---|
| F1 | Contracts: the three files of `artlibrary.federation.v1` in `proto` with the frozen limits and a test against a table, the internal package `artlibrary.friends.v1`, the additions to `artlibrary.library.v1`, the gateway types, the client interfaces with an in-memory implementation and simulated other instances. It starts with the transport trial, see [Notes for implementation](#notes-for-implementation). | | The trial, and the suites `FriendsApiSuite`, `VisitApiSuite`, and `FederationAdminApiSuite` on the in-memory implementation |
| F2 | `services/common`: signer and verifier for requests and answers, nonces, limits, TLS client with safe connections | F1 | RFC vectors, changed calls, second use, the equality test for the general answer |
| F3 | `library`: `FindAccount`, `ListAccounts`, the switches, hidden books, the filter, the sharing counter | F1 | The byte comparison in [Hidden data](#hidden-data) |
| F4 | `federation`: friendships on one instance, the complete state table, blocks, invite links, and `VisitService` with the library and the covers of a friend on the same instance | F1, F3 | Each cell of [Messages and states](#messages-and-states). A search through all states: two users, two requests each, lost and late answers, removals, blocks, declines, and expiry. See the note for F4. An own test that the time of the answer to a request is equal for each reason (P-046). |
| F5 | Web: the door, the mail slot, the address book, invite links, blocks, the sharing switches with the first notice, on the in-memory client | F1 | A demo for the stakeholder |
| F6 | The routes of the `gateway` and the HTTP client: friends, sharing, visit and covers | F4 | The contract suites on the real services |
| F7 | Web: the visit through the door, the read-only room, the copy to the own wishlist, the closing room | F5 | A demo with 2,000 books |
| F8 | `federation`: document, key file, pins, recheck, rotation, administrator rules, inbox, outbox, remote friendships | F2, F4 | Two services in one process, lost, repeated, and unsigned messages |
| F9 | **Security review 1** by a separate agent: the verifier of F2 and the state machine of F8, with the fixes | F8 | The report has no open blocker |
| F10 | `federation`: shared library and covers of another instance, structure checks, fallbacks, memory limits. The document in the gateway. | F6, F9 | 3,000 books, hostile answers, an end and a hidden book during a stream |
| F11 | Administrator: the routes, the self-test, and the web part in the desk drawer: modes, lists, account switches, rotation, new lock | F5, F8 | The contract suites, a demo. Each administrator route rejects another account and a request without a session: `federation` can't check the role. |
| F12 | Key backup and restore, `new-identity` and `accept-key`, the upgrade of an existing instance, the letter for existing users | F5, F8 | A restore of each part alone, an upgrade from the last release of milestone 1 |
| F13 | Deployment: Compose file for two instances, Caddy file with two public paths, all-in-one image, metrics, draft of the guides | F10, F11, F12 | A smoke test in CI with two instances |
| F14 | **Security review 2** by a separate agent: F10 (signed streams, the check of a read, hidden data), F11 (administrator routes), F12 (`new-identity`, `accept-key`), and the deployment of F13 as a stranger sees it, with the fixes | F13 | The report has no open blocker |
| F15 | Trial on the internet: way 1, WireGuard, and frp, with gRPC, TLS-ALPN-01, and the PROXY protocol. The final guides. | F14 | A visit between two real homes or servers |
| F16 | End-to-end tests with two browsers, compatibility tests of two releases | F7, F13 | |

What can run in parallel:

| After | Packages |
|---|---|
| F1 | F2, F3, F5 |
| F3 | F4, next to F2 and F5 |
| F4 and F5 | F6, F7, and F8 (F8 also needs F2) |
| F8 | F9, F11, F12 |
| F13 | F14 and F16 |

- After F6 and F7, friends on one instance work. This is a possible first release. It has no contact with the internet.
- No instance is reachable from the internet for this project before F14 is done.
- The milestone is complete after F15 and F16.

## Notes for implementation

These notes come from the review of this design and from the trial of the transport in F1.

### F1: the transport

Build 191 of kotlinx-rpc carries the transport of the design. No fallback is necessary. The code is in the package
`common.federation` of `services/common`, and its tests are the proof. It uses the grpc-java builder that kotlinx-rpc
gets from the provider of T-033.

| Topic | How it works | Test |
|---|---|---|
| Bytes at the server | The builder wraps each service with a marshaller for byte arrays (`ServerInterceptors.useMarshalledMessages`). `CallGuard` gets the complete request before a handler starts. | `FederationServerTest`: a request that no serializer makes arrives unchanged |
| Rejection | The guard ends the call with a status and trailers. The handler doesn't run, also for a stream. | `rejectsBeforeTheHandlerRuns`, `rejectsChangedRequests`, `rejectsWrongNumberOfMessages` |
| Bytes at the client | An interceptor delays `start()` until the message exists, serializes it one time, signs, and sends these bytes. | `sendsTheBytesThatItSigned`, with a serializer that makes other bytes each time |
| Signature of each call | The signer is an element of the coroutine context. So one connection serves friendships with different keys. A call without a signer fails before it is sent. | `usesTheSignerOfEachCall`, `needsASigner` |
| Signed answers | The server hashes each message and adds the signature to the trailers, also for an error of a handler, a message that isn't valid, and a time limit. The client holds the answer until the check. | `rejectsChangedAnswers`: a cut connection, no trailers, and a changed, moved, removed, or added message |
| Trailers in the code of the caller | A signed error is a `GrpcStatusException` with `trailers`. An answer without a valid signature is `UNAVAILABLE`, and its cause `UnverifiedAnswerException` has the status and the trailers that arrived. | `givesSignedErrorsWithTheirTrailers`, `givesUnsignedErrorsAsUnverified` |
| TLS | The client connects to the checked IP address. `overrideAuthority` sets the name for SNI, for the certificate, and for `:authority`. It asks no DNS and uses no proxy of the system properties. | `FederationTlsTest`, with a name that never resolves |
| HTTP/2 only, no redirects | The client ends the connection without ALPN `h2`. A redirect is an answer without a signature. | `needsHttp2`, `followsNoRedirect` |
| Time limits | The server ends the call and cancels the handler, also when the caller never completes the request. | `endsCallsAtTheTimeLimitOfTheServer` |
| Cancellation | It reaches the handler of the other instance, also through a proxy. | `cancelsTheHandlerOfTheOtherInstance` |
| Slow reader | The handler waits when the windows of the connection are full. | `stopsTheHandlerForASlowReader` |
| Limits | The server has its own limits. The internal servers in the same process keep 64 MiB. | `limitsTheSizeOfRequests`, `rejectsHeadersAboveTheLimitOfTheContract`, `keepsTheLimitOfInternalServers`, `limitsTheCallsOfAConnection` |
| Services of the port | The server accepts only services of `artlibrary.federation.v1` and has no health service. | `servesOnlyTheContract` |
| Traces | Another instance doesn't get the trace IDs. The server doesn't use the trace IDs of a request. | `sendsNoTraceToOtherInstances`, `givesTheTelemetryNothingFromAStranger` |

Known limits:

- The proxy in the tests is a program of grpc-java. F13 tests Caddy, nginx, and Traefik.
- The client counts the bytes of the messages and the memory of the objects that the parser makes from them, see [F10](#f10-visits-between-instances).

### F2: signatures, limits, and safe connections

The code is in the package `common.federation` of `services/common`. The public types are the interface for the
`federation` service. All other types are internal.

What the service calls, in this order:

| Step | Package | Call |
|---|---|---|
| 1. Read the domain and the key | F8 | `FederationDomain.parse`, `InstanceKey.load`. A `SigningKey` can also use another store. |
| 2. Know the other instances | F8 | Implement `Peers`: the keys, the friendships, and the rules of the administrator, all from memory. `InMemoryPeers` is for tests. |
| 3. Load documents | F8 | One `DocumentLoadScheduler`. It makes three `HttpsDocumentLoader` and gives each result to `onLoad`. For an own user, call `loadForUser`. |
| 4. Compare the keys | F8 | `InstanceDocument.compareWith(pin)` gives one of the cases in [Pinning a key](#pinning-a-key). |
| 5. Check the friendship of a request | F4, F8 | Implement `CallAuthorization` with the order in [Authorization](#authorization). It runs before each handler and can use the database. |
| 6. Start the port 8484 | F8 | `federationServer` with a `FederationServerConfiguration` |
| 7. Answer a call | F8, F10 | A handler gets the caller with `VerifiedCaller.current()`. It throws only `FederationException` for an error of the contract. |
| 8. Call another instance | F8, F10 | `EndpointResolver.resolve`, `FederationClients.create`, then `RequestSigner.call` |

```kotlin
val peers = StoredPeers(database) // F8
val resolver = EndpointResolver(allowPrivateAddresses) { ownAddresses.current }
val loads = DocumentLoadScheduler(
    peers,
    createLoader = { HttpsDocumentLoader(resolver, extraAuthorities) },
    onLoad = { domain, load -> pins.update(domain, load) },
)
val server = federationServer(
    host, port, telemetry,
    FederationServerConfiguration(
        domain, key = { keys.current }, peers, loads,
        authorization = { caller, request ->
            if (request is ReadSharedLibraryRequest) {
                val friendship = friendships.find(request.friendshipId, caller.domain, request.readerUserName)
                    ?: throw FederationException(FederationError.NOT_FRIENDS)
                if (friendship.key != caller.key) throw FederationException(FederationError.FRIENDSHIP_PAUSED)
            }
        },
        trustedProxies, sourceLimits,
    ),
) { registerService<SharedLibraryService> { sharedLibrary } }

val signer = RequestSigner(domain) { keys.current }
val clients = FederationClients(telemetry, extraAuthorities)
for (endpoint in resolver.resolve(document.endpoints.first().host, document.endpoints.first().port)) {
    val client = clients.create(endpoint)
    try {
        val answer = signer.call(friend.domain, friendship.key) {
            client.withService<FriendshipService>().confirmFriendship(request)
        }
    } catch (e: FederationCallException) {
        // Only an error with `isSigned` can change a record.
    }
}
```

The real authorization also checks the state before the key.

| Topic | How it works | Test |
|---|---|---|
| Checks of a request | `RequestVerifier` does all checks in one function. No other code can accept a request. | `FederationGuardTest`, and `rejectsEachChangedByteOfARequest` with changed HTTP/2 frames |
| General answer | One status without text and trailers for each failure before a valid signature, also for an exception | `givesOneGeneralAnswer`, `hidesAFailureOfTheKeyStore`, `hidesAFailureOfTheGuard` |
| Equal time (Gradle task `:services:common:timingTest`, a part of `check`) | One signature check for each request. The JDK reads half of all public keys about 10 microseconds slower. So each check also reads a key of the other half. | `GeneralAnswerTest`: at least 10,000 calls on an idle and 10,000 on a full server, with loads. Each domain has a new name in each round, because a repeated name is faster. A noisy machine makes more calls, until the result is exact enough. A machine with too much other work gives no result after 5 minutes, and the test fails: run it alone. On each machine, it excludes a difference above about 35 microseconds. One check has about 280 on a laptop and 550 in CI. On a quiet laptop, it finds about 12. |
| Equal loads | See [Limits](#limits). | `hidesTheVictimFromTheOwnerOfACanary` |
| Proof of an error | `isSigned` is true only for an error whose signature this call checked. An error of the own code in the block, or of another call, isn't signed. A block can have only one call. | `countsOnlyTheAnswerOfThisCallAsSigned`, `allowsOneCallInABlock` |
| A peer that doesn't read | The server resets the stream 2 seconds after the time limit. | `takesThePlaceOfAPeerThatDoesNotRead`, `closesIdleAndOldConnections` |
| Large headers | Up to 32 KiB, only the call ends. | `endsOnlyTheCallWithLargeHeaders`, `rejectsHeadersAboveTheLimitOfTheContract` |
| Second use | A request works one time. An old answer doesn't match a new request. | `acceptsEachRequestOnlyOneTime`, `rejectsASecondUseOfARequest`, `rejectsAnOldAnswer` |
| Nonces | 100,000 in total, half of them only for domains with a friendship. 10,000 for each domain with a friendship, and 200 for each other registrable domain. The service keeps a nonce for 10 minutes and 10 seconds, because the clock of the caller can be 5 minutes ahead. | `boundsTheNonceStore`, `letsNoStrangerTakeTheNoncesOfOthers`, `storesNoNonceOfARefusedCall` |
| Limit for a source | Each call counts as a failure until its signature is valid. So calls without an end count too. | `limitsTheFailuresOfASource`, `countsCallsThatNeverEndAsFailures` |
| Incomplete requests | 5 seconds, and 256 places for all callers. A new call ends the oldest incomplete one. | `endsIncompleteRequestsAfterAShortTime`, `endsTheOldestIncompleteRequestForANewOne` |
| Places after a valid signature | 128 calls, half of them only for domains with a friendship. 32 calls and 4 library streams for each of these domains, and 8 calls for each other registrable domain. | `reservesPlacesForFriends` |
| Threads | The checks have their own 2 to 8 threads. The handlers of kotlinx-rpc run on the threads of `Dispatchers.Default`. | |
| Errors of a handler | Only `FederationException` passes. Each other error, also the status of an internal service, becomes `INTERNAL` or `UNAVAILABLE` without a text. | `hidesInternalErrors` |
| Failure of the own signature | The call ends with `INTERNAL` without a signature. | `closesTheCallWhenTheSignatureFails` |
| Telemetry | No label has a path, a domain, or a host that another side selected. Unknown calls have one name. | `givesTheTelemetryNothingFromAStranger` |
| Limits of an answer | 256 MiB for all held answers, and 10 seconds between two messages | `limitsTheMemoryOfAllAnswers`, `endsAnAnswerWithALongPause` |
| Addresses | One forbidden address rejects the name. The client gets only checked addresses. | `EndpointResolverTest`: the first and the last address of each range |
| Document | A strict parser: no second value for a name, no bytes that aren't UTF-8, only canonical keys. The loader uses HTTP/1.1. | `InstanceDocumentTest`, `DocumentLoaderTest` |

Rules for the keys and the signatures:

- The tests have the vector B.2.6 of RFC 9421 and own vectors from OpenSSL, and compute each one a second time with Bouncy
  Castle.
- The code names the provider `SunEC`, so another library can't replace it.
- JDK 21 accepts a public key at the identity point with `S = 0` for each message. It rejects `S + L`. So
  `InstancePublicKey.parse` accepts only the canonical form of a point in the group of prime order. This rejects the
  eight keys of small order, and also keys with a part of small order.
- `KeyRotation` signs the text of a rotation. Each line has a line feed at the end, also the last one.
- Don't use the HTTP header `date`. A proxy can set it. The time is in the trailer `art-library-time`.
- Compare hashes and proofs in constant time.

Other facts:

- A rate limit counts in a window that starts with the first call. Two windows next to each other can have twice the limit in
  a short time.
- The registrable domain comes from the [Public Suffix List][psl] in Guava, with its private part. Guava has the Apache
  License 2.0, and the list has the Mozilla Public License 2.0. An update of Guava updates the list. For a suffix that isn't
  in the list, the last label is the suffix.
- The log has at most 10 entries in 1 minute for the errors that a stranger can cause.

Checklist for F8, with the test for each item:

- [x] Store the pin with `PinnedKey`: the key and its older keys. Change it only with `replaceWith`. An older key needs a proof:
  it is in `provenOlderKeys`, or it was the pin before a `PROVEN` change. After an `UNPROVEN` change, the replaced pin isn't
  an older key. The new key can belong to an attacker, and the return of the real key must start the recheck.
  `theRealKeyCanComeBackAfterAnAcceptedOne`, `realKeyComesBackAfterEachUserAcceptedAnotherOne`
- [x] A document alone never changes a pin. Only `NONE` and `PROVEN` apply at once. `UNPROVEN` needs the loads after 1, 3,
  and 6 hours with the same key each time. `aNewKeyNeedsSixHours`, `lateRechecksKeepTheirDistance`, `anotherNewKeyStartsAgain`
- [x] `Peers` answers from memory. Load the data before the port opens. `outboxAndInboxSurviveARestart`
- [x] The new key of a recheck is valid only for `GetCapabilities` and new requests. Compare `caller.key` with the key of the
  friendship for all other calls. `aNewKeyPausesAndGivesNoPower`
- [x] Find the own addresses with `OwnAddresses.lookUp` for the own domain and the own endpoint, at the start and then again
  from time to time. It allows a private address, because the own network can have split DNS. Keep the last `Known` value when
  a later lookup fails. In the state `NotKnown`, no contact is possible, and the log has a warning. `PublicNetwork` does it each
  minute. No test covers the lookup with real DNS.
- [x] Limit the number of stored keys for strangers. `boundsTheKeysOfStrangers`, `strangersLeaveNoRows`
- [x] Limit the friend requests by `FederationDomain.registrable`: `countsTheRequestsOfOneOwner`, `oneOwnerHasFewPlacesInTheList`.
  The limit for the reads of each friendship is a part of F10.
- [x] Limit the loads because of `hasUnknownKey`. An attacker on the network can set it. `answersWithAnUnknownKeyCauseFewLoads`
- [x] Only an error with `isSigned` changes a record. A signed `UNAUTHENTICATED`, `INTERNAL`, `RATE_LIMITED`, or
  `INSTANCE_NOT_ALLOWED` never does. The outbox tries again. `onlySignedAnswersChangeRecords`,
  `blockOfAnInstancePausesInBothDirections`
- [x] A trusted proxy is the address of the proxy, not a complete container network. Show a warning when all callers have one
  address. `warnsWhenAllInstancesHaveOneSource`. The warning is in the log. The self-test shows it as `SHARED_SOURCE`.
- [x] Resolve the endpoint again after a failed connection. A client always connects to the same address. Each call of
  `SignedInstanceCalls` resolves the name.

Checklist for F10:

- [x] Count the memory of prepared answers. `VisitMemory` does it, because a visit waits for its memory. `oneOwnerHasOnlyAPartOfTheMemory`
- [x] Give each destination only a part of the 256 MiB for received answers. Otherwise one hostile friend can hold all of it
  with 4 streams. `oneOwnerHasOnlyAShare`, `manySmallObjectsDoNotFillTheMemory`
- [x] Test a library stream with a peer that doesn't read. `aPeerThatDoesNotReadLosesItsPlace`
- [x] No internal call is inside `RequestSigner.call`.

Checklist for F11:

- [x] The self-test has its own resolver from `EndpointResolver.forSelfTest`, and its own way for a request with the own domain. It
  never weakens `RequestVerifier`, which rejects each such request.
- [x] It checks the trailers and the source address through the real proxy.
- [ ] It checks a request with headers above the limit through the real proxy. The self-test can't see from inside if the proxy ends the
  streams of others, see D-063. The checklist for F13 has the test.

Checklist for F13:

- [x] For Caddy, nginx, and Traefik: send headers of 12 KB and of 50 KB next to an open call of another caller. The call must not end. Set the
  limit of the proxy for headers below 32 KiB. The test uses a waiting call and not a library stream. Without the limit of the proxy, the call of
  the other caller doesn't end either: Caddy and Traefik follow the limit that `federation` announces, and nginx uses one connection for each call.

### F4: the search through all states

A small model explores each order of the messages between two instances: the two records, the inboxes, the outboxes, and
answers that get lost or arrive late. The review used such a model and found the rules for the order. F4 writes it as a
test of the real transition function, without a network and a database, and adds blocks, declines, expiry, pauses, and the
activation by a read.

- Without a cancel or a removal, each end state has equal records on both sides.
- With them, the test has a fixed list of the known unequal end states. A new one fails the test.
- In no state can a user read a library after an end on the side of the owner, or without the agreement of both users.
- After the recovery (both remove, one adds again), each end state is equal.

### F4: friends on one instance

The service `services/federation` has the port 8483 with all calls of `artlibrary.friends.v1`.

| Part | State |
|---|---|
| `FriendsService` for two users of one instance, and for other instances | Complete |
| `VisitService` | Complete. For a friend on another instance, see [F10](#f10-visits-between-instances). |
| `InstanceSettingsService` | Complete. For the self-test, see [F11](#f11-administrator-routes-and-self-test). |

- `Transitions.kt` is the only code that changes a state. It has the complete table [Messages and states](#messages-and-states).
- The search in `ExplorationTest` uses two users of one instance with the real service. For two instances, see
  [F8](#f8-friends-on-other-instances).
- P-046 needs the same work and not only the same answer. `EqualWorkTest` compares the SQL statements and the time. These
  rules keep the work equal:
  - The service looks for the recipient after all checks of the sender. The lookup and all transactions after it take 50 ms together
    in each case (`EqualTime`). This is also true for a cancel and for the block of an address, because the block ends a sent request.
  - The 50 ms have an exact end (`EqualTime.kt`). A timer alone wakes 0.3 to 0.8 ms late, and this delay depends on the length of the work. So the
    timer ends 2 ms early, and a loop waits for the rest. One thread does this for all calls, in turns, so it needs one processor core at most. One
    instance can send 600 calls in 1 minute. With one waiting message for each call, these are 30 waits in 1 second, or 6% of a core.
  - The delay of 100 ms after a failed signature (T-138) needs no exact end. The answer is already sent, and the timer starts before the first
    look at the domain, so no work can change its delay.
  - For another instance, a request, a confirmation, an end, and each waiting message have this time. A burst of messages to one name
    needs one time for each of them. With one time for all, the sum of the small differences would be visible.
  - The search for the next waiting message is in the fixed time too, and the last search, which finds nothing, has its own one. Otherwise this
    statement runs right after a fixed time, and it is faster when the work before it was longer: 0.05 ms for 20 ms of work. So a
    confirmation takes at least 100 ms.
  - The messages of one sender have turns, and a turn ends with the fixed time, not with the work. So a read or a confirmation at the same
    time as the job can't see when the work was over.
  - These paths have the fixed time: a request, a cancel, and a block of an address by a user of this instance; a request, a confirmation, and an
    end from another instance; and each waiting message, in the job and in a call.
  - A read by another instance has no fixed time, except for the waiting messages of its reader. It has the same statements for each caller who
    isn't a friend, and its lookup of the owner runs only after both users agreed.
  - **What remains: the end of the work is visible on two paths.** The difference between two recipients is at most about 0.15 ms there, so it
    is accepted. See D-CI3-3 in [tech-debt.md](tech-debt.md).
    - The own list: `GetFriends` has no lock and no fixed time. A user who calls it in a loop during an own request sees the sent request when
      the work is over, and not after the 50 ms.
    - A read by a friend: it takes the lock of the owner's account. So it waits for the work of a request that another user of the same instance
      sent to this owner. It can show how the owner treats this other user, for example a block. It never shows if a user exists, because the
      friend knows the owner.
  - The limits of the inbox have the fixed time too, because they are a part of the work.
  - A call waits for the turn of its sender for a third of the time that its caller waits (`CallKind.patience`): 3.3 seconds for a message and a
    page, 5 seconds for a cover. Then the answer is `RATE_LIMITED`. The job never waits for a turn. It skips the sender, and the call that has
    the turn starts the job again at its end.
  - The fixed times of one sender add up. A visit after 60 waiting messages of the same sender takes 3.4 seconds. 60 is the limit for the
    requests of 1 hour, and for the ends without a friendship. The ends of an instance with a friendship have only their 1,000 places in the inbox. After
    the deletion of an account with 500 friends on one other instance, that instance needs at least 25 seconds for the 500 messages, in the background. See D-CI3-5 in [tech-debt.md](tech-debt.md).
  - Equal statements alone aren't enough. PostgreSQL inserts a row for one recipient and changes a row for another one, so the same
    statements took up to 0.15 ms more or less. Before, only the lookup had a fixed time, of 20 ms, and this difference was visible.
  - The work needs less than 15 ms in 95% of the calls on 2 busy processors. When it needs more than 50 ms, the small difference stays.
  - The same statements run for each recipient, also for a name without an account. It has the account ID 0.
  - A request without effect stores an `ENDED` row, so that a later cancel finds a row too.
- The `version` for the friend is a hash of the header and of the items that the friend gets. An item that the catalog doesn't have isn't
  in it.
- At most 4 calls of `GetSharedOutline` and `GetSharedItems` run at the same time for all visits, because the owners use the same 10 database
  connections of `library`.
- All pages for the own users share a memory budget, `FEDERATION_VISIT_MEMORY_MIB`. A page reserves 8 MiB before the read. After the read, it changes
  this to an estimate of its size. It holds the memory until the gateway has the answer.
- An account reads at most 2 pages at the same time. A page waits for at most 10 seconds for its place and as long for its memory. Then the
  answer is `UNAVAILABLE`. A page has at most 32 seconds.

| For | Note |
|---|---|
| F6, F11 | The gateway also trims the pattern of `AddInstanceRule`. |

### F8: friends on other instances

The `federation` service opens the port 8484 only with a domain. The port has `InstanceService`, `FriendshipService`, and
`SharedLibraryService`.

| Part | Code |
|---|---|
| Own key, key file, rotation | `instance/OwnKeys.kt`, `instance/KeyFile.kt` |
| Pins, recheck, and `Peers` | `peers/Peer.kt` (the rules, without a database), `peers/KnownPeers.kt` (the copy in memory), `peers/StrangerKeys.kt` |
| The state table | `friends/Transitions.kt` |
| Messages from other instances | `remote/ReceivedMessages.kt`, `remote/Inbox.kt` |
| Messages to other instances | `remote/Delivery.kt`, `remote/Outbox.kt`, `remote/InstanceCalls.kt` |

Rules of this implementation:

- **A pause because of the key** isn't stored. A record is paused when its key isn't the current key of the domain. The current key is
  the pinned key, or after the recheck the new key. So a pause ends in the moment when the pinned key returns.
- **A letter next to a live record** (asks again, or a request with another key) is a second row in `friendship` with `is_waiting`. When
  the first row ends, this row is the record.
- **After a decline of such a letter**, the next requests with the same key make no letter until the request expires, as for each
  other declined request.
- **The `ENDED` markers** for replaced IDs are the rows of `seen_request`: the ID of each received request and of each end. A
  request with such an ID has no effect.
- **A name without an account** has its own account ID, from a hash of the name (`nobody`). So the lookups for one unknown name don't
  read the rows of the others. A row that only makes the work equal leaves the database in the next cleanup.
- **The row of a domain in `peer`** stays for 31 days after its last message, whoever the recipient is. The key in it is usable without
  a limit only when an own user decided something: `PeerStore.neededDomains`.
- **An ID belongs to an address.** Two instances can select the same ID. When two users agreed to a friendship with one ID and one friend, a
  read with this ID gets `NOT_FRIENDS`.
- **A held message stops nobody.** A message for an old key waits, and the messages of a later friendship go out before it.
- **A rotation during a call, or while a message waits in the inbox:** the message counts as one with the new key, because a proof
  connects the two keys. Compare a record only with `ReceivedMessages.currentKeyOf`, and not with the key of the signature.
- **No message leaves during a recheck**, or without an endpoint that has a proof (`Peer.holdsMessages`). Otherwise a short attack on DNS gets the names and the IDs in a message, before any pause.
- **A false endpoint stops nothing.** `Peer.endpoints` always has the last endpoints with a proof by the current key.
- **Order of the locks:** the accounts, then the domains. A change of a key locks the domain and no account.
- **Keys of the database** go through a cache. The check of a key takes about 1 ms, so a record with a key made an answer slower than no
  record. The timing test found it. The start reads all keys one time.

| Case | Test |
|---|---|
| Each cell of the table | `TransitionsTest` |
| Each order of the messages between two instances, with the real transition functions | `ModelExplorationTest`: about 1 million states. It has a fixed list of the unequal end states, and proves the recovery from each one. |
| Random walks of two services with their databases: lost and late messages, actions during a call, blocks, pauses, rotations | `RemoteExplorationTest` |
| Key changes: a proven rotation, a new key, the return of the real key, a lost key | `RemoteKeyTest`, `PeerKeysTest` |
| Delivery, restart, invites, rules of the administrator | `RemoteFriendsTest` |
| Hostile instances | `RemoteLimitsTest`, and `InboxTest` for the places in the inbox and the turns of the senders |
| Attacks that look for a user (P-046) | `RecipientSecrecyTest`: known sequences. `SecrecyExplorationTest`: the same random calls to a service with the user and to one without. All answers and loads must be equal. |
| The same work for each recipient (P-046) | `EqualWorkTest`: the statements, and the time of a request, a cancel, a read, and an end, also after 40,000 earlier requests. For the time, the lookup and each change of a row take 4 ms more for an existing account, so a small leak becomes a large one. The recipients also include an account that is off, a deleted account, and an open invite link of a user who is off or blocks the sender. Tests with only a lower limit check that each action and each waiting message has the fixed time. `EqualTimeTest` checks the rules of the fixed time with virtual time, also after an exception, and measures its end for work of 1 to 21 ms. |
| The log, the traces, and the metrics | `TelemetryPrivacyTest` |
| Two services over TLS with real signatures | `TlsTest` |
| The key file, also after a stop in the middle of a rotation | `InstanceKeyTest`, and `InstanceKeyFileTest` in `services/all-in-one` |

`ModelExplorationTest` finds no state with two active friendships under different IDs. The unequal end states without an expiry and a
block are a letter whose sender has no request any more, declined requests, which nobody sees, and a sent request after the other user
declined.

| Task | Tests |
|---|---|
| `:services:federation:test` | All tests except the next two rows, also `SecrecyExplorationTest`. A part of `build`. |
| `:services:federation:timingTest` | The time measurements of `EqualWorkTest`. A part of `build`. It takes about 23 minutes. On a busy machine, run it alone. In CI, the job `timing-tests` has one runner for it and one for the timing tests of the other modules. The check `timing` needs both. |
| `:services:federation:slowTest` | `RemoteExplorationTest`, `ExplorationTest`, and the tests of `TlsVisitTest` that wait for a time limit. Not a part of `build`. CI runs it on `main`. |

`RemoteExplorationTest` starts with the seed 1. For other walks, set the variable `WALK_SEED` and run the test with `--rerun`.

| For | Note |
|---|---|
| F11 | `RunSelfTest` needs its implementation. `PublicNetwork.loadOwnDocument` loads the document of the own domain with `EndpointResolver.forSelfTest`. |
| F11 | `StartKeyRotation` loads the document one time in the call, for at most 5 seconds. For a static document, the service then checks each minute. |
| F11 | A home network that can't reach its own public address from inside can't load its own document. Then `StartKeyRotation` fails with `FAILED_PRECONDITION` and the reason `DOCUMENT_NOT_LOADED`. |
| F11 | `FinishKeyRotation` needs a route. Its value is `InstanceKey.nextKeyId`. Show it only while a rotation waits, with a warning: when other instances can't load the new document, all contact with them stops until they can. |
| F11 | An instance with an endpoint without a proof has the error `NO_DOCUMENT` in the list of known instances. |
| F13 | The images have a volume at `/data/federation` and open the port 8484. The Compose file doesn't publish it, and it passes the variables `FEDERATION_*`. |
| F13 | One process of `federation` for one database. `DatabaseLock` refuses a second one at the start, see [One process](#one-process-for-one-database). |

### F10: visits between instances

| Part | Code |
|---|---|
| The visible library of an own user, for all friends | `grpc/OwnLibraries.kt`, `grpc/Room.kt` |
| The token of a page | `grpc/PageTokens.kt` |
| The memory and the places of the visits | `grpc/VisitLimits.kt` |
| Answers to other instances | `remote/SharedLibraryServiceImpl.kt` |
| Visits to other instances | `remote/RemoteVisits.kt`, and `grpc/VisitServiceImpl.kt` for the messages to the gateway |
| Checks of an answer | `remote/RemoteRoom.kt`, `remote/RemoteRecords.kt`, `remote/RemoteCover.kt`, `CleanText.kt` in `services/common` |
| Connections for visits | `remote/InstanceConnections.kt` |
| Memory of an answer before the parser | `LibraryAnswerMemory.kt` in `services/common` |

Rules of this implementation:

- **The owner comes from the friendship.** Each check calls `ReceivedMessages.authorizeRead` again: before each page, before its signature, and
  before each part of a cover. No name of an owner is in a request.
- **The order of the checks of a page:** the friendship, the limits, the token. So the token shows nothing to a caller without a friendship.
- **A visible change ends the visit with `ABORTED`.** The first page reads again instead, at most 3 times.
- **The memory counts before the parser.** An empty read has 2 bytes in a message and about 200 times more as an object. So the client counts
  the objects and the values in the bytes, with a cost for each type. In the measurements, the parser needed at most 0.99 of the estimate. The
  largest page of an honest instance needs 11.3 MB, and the limit is 14 MiB (14.7 MB).
- **The memory of an answer is reserved until the end of its checks.** `HeldAnswer` gives it back.
- **A page never waits for the complete budget.** It takes at most the share of its owner. So a slow instance can't stop the visits to other
  friends.
- **One more try:** after `ABORTED` on the first page, after a failure of the other instance, and after an answer without a signature. All tries together have 30
  seconds, and 15 seconds for a cover. After an answer without a signature, the service also loads the document, at most each 5 minutes.
- **The marks:** a signed `NOT_FOUND` sets `NOT_AVAILABLE`. A signed `FRIENDSHIP_PAUSED` or `INSTANCE_NOT_ALLOWED` sets `PAUSED`. The next
  visit with success removes the mark. A cover changes no mark.
- **No visit is in a log**, and a failed visit makes no new error day for the administrator (P-049). It can cause a load of the document, and this load can
  change the row of the instance. Otherwise the database changes only for a new display name and for a mark.
- **The connections:** a connection stays open for at most 5 minutes, and 1 minute without a call. At most 32 are open. After 5 minutes, the
  service resolves the name again. The messages about friendships have their own connections.

| Result of the call | `closed` | Cover |
|---|---|---|
| No active record, or a signed `NOT_FOUND` | `NOT_FRIENDS` | `NOT_FOUND` |
| A rule of the own administrator, a new lock, a signed `FRIENDSHIP_PAUSED` or `INSTANCE_NOT_ALLOWED` | `PAUSED` | `FAILED_PRECONDITION` |
| A recheck of the key: no call goes out. The own instance knows this from the public document, so it tells nothing about the friend. | `CHECKING_KEY` | `UNAVAILABLE` |
| No endpoint with a proof: no call goes out | `OFFLINE` | `UNAVAILABLE` |
| A wrong token, or a signed `ABORTED` for a later page or for the second time | `CHANGED` | `UNAVAILABLE` |
| No valid signature, a wrong structure, a time limit, `RATE_LIMITED` | `OFFLINE` | `UNAVAILABLE` |
| A signed `LIBRARY_TOO_LARGE` | `TOO_LARGE` | |
| A signed `UNIMPLEMENTED` | `INCOMPATIBLE` | `UNAVAILABLE` |

| Case | Test |
|---|---|
| Hidden is equal to deleted, invisible and visible changes, the end of a friendship between two pages, the token, limits, large books | `SharedLibraryServiceTest` |
| Each way to close a room, marks, errors without a signature, nothing stored | `RemoteVisitTest` |
| Each error in the structure, each fallback, and the end of a visit to a hostile instance | `RemoteRoomTest` |
| The number of expensive reads for an old token, with the real `library` service | `RealLibraryTest` |
| Files that aren't a small picture, data that isn't a part of the picture | `RemoteCoverTest` |
| Changed frames, a hostile owner, a slow owner, a peer that doesn't read, a dead connection, 5 visits of 50,000 books at the same time with the heap of the default container | `TlsVisitTest` |
| The rows of an older release after the migration V3 | `PeerMigrationTest` |
| The routes of the gateway with two complete instances, and a visit of 50,000 books | `TwoInstancesTest` in `services/all-in-one` |
| The client puts the pages together | `VisitApiTest` in `shared/client`, and `VisitApiSuite` |

| For | Note |
|---|---|
| F11 | The error `NO_DOCUMENT` of an instance now also means: the document has an endpoint without a proof, and the calls still work. Reachable and an error at the same time is normal. |
| F11 | The settings must show no number and no time of a visit. The service has no such value. |
| F13 | `federation` has three limits for memory: 64 MiB for the pages of own users (`FEDERATION_VISIT_MEMORY_MIB`), and an eighth of the heap each for received answers and for sent pages, at most 256 MiB. With the default container of 768 MiB, that is 57 MiB each. The size of a library needs no other value. More memory only allows more pages at the same time. |
| F13 | A reverse proxy must pass a stream without a buffer for the complete answer, and it must allow 30 seconds for a call. It must allow one HTTP/2 ping in 10 seconds during a call. |
| F13 | `TestInternet` in the test fixtures of `services/federation` connects complete instances with TLS in one process. |

Security review 2 (F14) looks at these parts of F10:

| Part | Question |
|---|---|
| `SharedLibraryServiceImpl`, `OwnLibraries` | Does an error, a size, a time, or the end of a visit show a hidden book, a switch, or a change that the friend can't see? |
| `findCover` | Do a hidden item, an unknown one, and one of another user take the same time in `library` too? `EqualWorkTest` compares only the statements of `federation`. |
| `ReadLimits` | Does `RATE_LIMITED` show something? After an old token it shows a change, see the threats. Only the friend of the record gets it. The limits are only in memory, so a restart resets them. |
| `PageTokens`, `PagePlace`, `RemotePlace` | Can a friend use a token for another friendship, another account, or another version? Does its size, a time, or an error show the sharing counter? |
| The order of the checks in `readLibrary` | Does a page with a token show more to a stranger than a first page? |
| `OwnLibraries.stateOf`, `LibraryMeasure.editionSum` | Can a visit have data of two versions? The sum isn't a protection against an owner who wants a wrong result: the owner can show anything. |
| `memoryOfLibraryAnswer` | Is there a message that needs more memory than the estimate? The highest measured part is 0.96. |
| `HeldAnswer`, `VisitMemory` | Is there a way to end a call that doesn't give the memory back, or gives it back before the objects are free? |
| `VisitBuilder` in `shared/client` | Which false pages can a hostile instance give to the browser? Only the client compares the IDs of different pages. Do the limits in `VisitLimits` stop an honest visit? |
| `Jpeg` | The content of the Huffman tables and of the scans goes to the browser without a check. |
| `cleanName` and `cleanLines` | Which characters still make two names look equal? Look-alike letters and many marks on one letter stay. |
| `withEndpointsOf`, `withKeys`, `acceptOffer` in `Peer.kt` | Can the owner of an offered key, or an old document, change the endpoints of the pinned key? |
| `InstanceConnections` | Can a connection serve another domain than the one that it was opened for? |

Changes of `artlibrary.federation.v1` after the first version of F10. No release has the old form, so there is no compatibility path:

| Message | Change |
|---|---|
| `ReadSharedLibraryRequest` | New `page_token` |
| `ReadSharedLibraryResponse` | The stream has one page: `start` in place of `header`, then `batch` |
| `SharedPageStart` | New: `version`, `unchanged`, `library` only in the first page, `first_item`, `next_page_token` |
| `SharedLibraryHeader` | No `version` and no `unchanged` |
| `SharedShelf`, `SharedCart` | `item_count` in place of the IDs of the items |

The next change is for the wings of a library (step M0 of [media-model.md](media-model.md#new-fields-of-artlibraryfederationv1)). That document has the
table of the messages and the order for a review.

### F11: administrator routes and self-test

This part has the services and the client. The web app doesn't use them yet.

| Part | Code |
|---|---|
| Routes and the check of the role | `gateway/admin`, and `withAdministrator` in `gateway/auth/Session.kt` |
| The order of the checks, the results, and the limits | `instance/SelfTest.kt` in `services/federation` |
| The connections of the self-test | `OwnEndpointProbes.kt` and `CaaRecords.kt` in `services/common` |
| The way for the signed call to the own domain | `OwnCalls.kt` in `services/common` |
| One change at a time, also after a cancellation | `ChangeLock.kt` in `services/federation` |
| The closed port before the first account | `grpc/FirstAccount.kt` in `services/federation` |
| The client | `HttpFederationAdminApi.kt` in `shared/client` |

The routes are in [HTTP API](architecture.md#federation-settings).

Rules of this implementation:

- **The target is fixed.** No request has a field for a host. The self-test uses the domain and the endpoint of the configuration, with the
  addresses that `EndpointResolver.forSelfTest` checked.
- **A private address needs `FEDERATION_ALLOW_PRIVATE_ADDRESSES`.** Without it, the checks of the network don't connect, and their result is
  `PRIVATE_ADDRESS`. A local address and a metadata service are never allowed.
- **The limits:** one self-test at a time, 5 in 10 minutes for the instance, and 23 seconds for all checks. A check without a result at the
  end is `NOT_CHECKED`.
- **No text comes from the network.** A result has a check, an outcome, and a reason from a closed list.
- **No connection isn't a failure.** The router can be the reason, so the result is `NOT_CHECKED` and never `OK`.
- **The own call:** `RequestVerifier` still rejects each request with the own domain. The self-test announces the nonce of its next request.
  `OwnCalls` accepts one request with this nonce, for `GetCapabilities` only, with the signature of the current key and a correct time.
  Without a self-test, no nonce is announced.
- **The own call needs no place in the limit of its source.** With a proxy that isn't trusted, all callers share this limit, and one stranger
  can use it up. The self-test must find this problem at this time too. Only a request with the announced nonce passes, one time.
- **A canceled call leaves no half change.** The gateway cancels a call after 10 seconds. A change of the key, the mode, or the lists that
  started runs to its end: the database, the memory, and the file. `ChangeLock` does it, also for the copy of the known instances.
- **A failed change is loaded again.** The connection can break during the commit, so the service doesn't know the result. The next use of the
  keys or of the settings loads the state from the database, and a job does it after at most 1 minute.
- **The settings and the check of each call have one state.** Each load of the settings also becomes the copy that the check uses.
- **A rotation starts from the key that the administrator saw.** The request has the ID of the current key. Another ID gives `ABORTED`.
- **The key file:** when the service can't replace it after a rotation, the current key stays in the file with the end `.next`. The log has an
  error. The service works and starts with this file. It refuses the next rotation and the confirmation of the backup until the move works.
- **The port 8484 is closed before the first account.** Each call of the contract gets `UNAVAILABLE` without a signature, before all other
  checks. The service asks `library` at its start and then every 2 seconds, until the first account exists. A call of an own user
  ends the wait too. So the port opens without a restart. When `library` isn't available at the start, the port stays closed until it is.
- **The log** has one line when the administrator sets the mode, starts a rotation, or finishes one without a check of the document. The
  line has the mode or the ID of the new key, and no account. `AdministratorLogTest`

| Check | `OK` | Other results |
|---|---|---|
| `DNS` | The domain and the endpoint have public addresses | `FAILED`: `NO_ADDRESS`, `FORBIDDEN_ADDRESS`, `TOO_MANY_ADDRESSES` |
| `DOCUMENT` | It loads with HTTPS and has the own domain, the current key, the own endpoint, and a valid signature of the endpoint. During a rotation, the next key is fine too. | `FAILED`: `HTTP_STATUS`, `DOCUMENT_NOT_VALID`, `OTHER_KEY`, `OTHER_ENDPOINT`, `ENDPOINT_NOT_SIGNED`, `CERTIFICATE_EXPIRED`, `CERTIFICATE_NOT_VALID`, `TLS_FAILED`. `NOT_CHECKED`: `MODE_OFF`. In the mode `off`, the gateway answers 404, so the check finds only a problem of the connection or of the certificate. A document of a static web server gets its normal result. |
| `CERTIFICATE` | It is valid for the host of the endpoint | `FAILED`: `CERTIFICATE_EXPIRED`, `CERTIFICATE_NOT_VALID`, `TLS_FAILED` |
| `HTTP2` | The endpoint selects `h2` | `FAILED`: `NO_HTTP2` |
| `SIGNED_CALL` | `GetCapabilities` returns with a valid signature in the trailers | `FAILED`: `WRONG_SERVICE`, `REQUEST_REJECTED`, `ANSWER_NOT_SIGNED` |
| `INTERNAL_PORT_CLOSED` | No internal service answers on the host and the port of the endpoint. The self-test calls `GetInstanceDocument` of `federation`, `GetInstanceInfo` of `library`, `GetEditions` of `catalog`, and the gRPC health check. It checks no other port and not the host of the document (D-068). | `FAILED`: `INTERNAL_INTERFACE_PUBLIC` |
| `SOURCE_ADDRESS` | The proxy is trusted and names its client | `FAILED`: `PROXY_NOT_TRUSTED`, `CLIENT_NOT_NAMED`, `SHARED_SOURCE`. `WARNING`: `SOURCE_LIMITS_OFF` |
| `CLOCK` | No known instance answered with `CLOCK_SKEW` today or yesterday. The service stores only the day. | `FAILED`: `CLOCK_SKEW`. The clock of the other instance can be the wrong one, because its answer has no signature. |
| `CAA_RECORD` | The closest record of both hosts names an ACME account for each allowed authority | `WARNING`: `NO_CAA_RECORD`, `CAA_WITHOUT_ACCOUNT`. The second one is also the result when the record allows no authority. |
| `WEB_APP_PRIVATE` | `/api/v1/instance` isn't on the public address: not on the port of the document, not on the one of the endpoint, and not on port 8443 of the host of the endpoint, where the files in `deploy` have the private web app | `WARNING`: `WEB_APP_PUBLIC`. With `WEB_APP_PUBLIC=true`, a public web app is `OK`. |

Each check of the network can also be `NOT_CHECKED` with `NO_CONNECTION`, `TIMEOUT`, or `DNS_NOT_OK`, or with the reason of the check that it
needs.

| Case | Test |
|---|---|
| Only an administrator, for each route and each body | `FederationAdminRoutesTest` |
| No session, and a request of another site, for each route | `BrowserProtectionTest` |
| The contract with the real services | `RealFederationAdminApiTest` in `services/all-in-one` |
| The results, the limits, and the fixed target | `SelfTestTest` |
| Forbidden addresses, certificates, CAA records | `OwnEndpointProbesTest` |
| The own call: nonce, key, call, time, one use | `OwnCallsTest` |
| The refusals of a rotation, two starts at the same time, a key file that can't change | `InstanceKeyTest` |
| A cancellation before each step of a change, a failed change, and a restart after it | `CanceledCallTest` |
| The port before and after the first account | `FirstAccountTest` |

| For | Note |
|---|---|
| Web part of F11 | Show `NOT_CHECKED` and `PRIVATE_ADDRESS` never as a success. Use the reason and not the text of an error. Ask before `finishKeyRotation`: when other instances can't load the new document, all contact stops until they can. |
| Web part of F11 | After the first start with a domain, the mode is `OFF`. Lead the administrator: backup, self-test, mode, self-test again. |
| Web part of F11 | Show the mode next to the report. In the mode `OFF`, `SIGNED_CALL` can be `OK`, and the calls of other instances are still rejected. |
| Web part of F11 | `StartKeyRotation` and the self-test take some seconds. A rotation can end with `CONFLICT`, and `ApiError.reason` has the cause. See [Reasons of a refusal](architecture.md#reasons-of-a-refusal). |
| F13 | The proxy for port 8484 must set `X-Forwarded-For`, and `FEDERATION_TRUSTED_PROXIES` must have its address. Otherwise `SOURCE_ADDRESS` fails. |
| F13 | `WEB_APP_PUBLIC` is the opt-in for the public web app. The proxy and `federation` read it. |
| F13 | The container needs a DNS server that answers CAA questions. Otherwise `CAA_RECORD` is `NOT_CHECKED`. |

Security review 2 (F14) looks at these parts of F11:

| Part | Question |
|---|---|
| `withAdministrator` | Is each route inside it? `federation` trusts the gateway. |
| `OwnCalls`, `FederationGuard.start`, `FederationGuard.acceptOwn` | Can another request than the one of the self-test get through while it runs? Does the time of an answer show that a self-test runs? |
| `OwnEndpointProbes` | The self-test sends one request without a signature to `/api/v1/instance` of each host and four to internal services. Can a wrong DNS record of the own domain use them against a third party? The limit is 5 self-tests in 10 minutes. |
| `HttpsDocumentLoader.loadBytes` | It has a path as a parameter. Only the self-test calls it. |
| `CaaRecords` | The JDK reads the answer of the DNS server. The result is one of four values. |
| `FederationSettings.proxy` | A client in the own network can cause a false `NOT_TRUSTED` for one hour. |

### F12: backup, restore, new identity, and upgrade

| Part | Code |
|---|---|
| The commands `backup-keys`, `new-identity`, `accept-key`, `cancel-rotation`: arguments, confirmation, output, exit codes | `KeyCommands.kt` in `services/federation`. The images of `federation` and `all-in-one` have them. |
| The changes of the key in the database and in the files | `instance/KeyRepair.kt`, `instance/StoredKeys.kt`, `instance/KeyFile.kt` |
| The reason and the repair in the log when the key and the database don't match | `OwnKeys.problemOf` |
| The backup and the restore of all parts | `deploy/backup.sh`, `deploy/restore.sh`. `deploy/backup-test.sh` tests both with a second Compose project. |
| The missing database of an older instance | `deploy/postgres/init-databases.sh`, which can run again |
| The state for the letter to existing users | `account.friends_letter` in the database of `library`, `SharingSettings.friendsLetter`, `DELETE /api/v1/library/sharing/letter` |

Rules of this implementation:

- **No route.** Only a person with access to the server can start `new-identity`, `accept-key`, and `cancel-rotation`. An administrator session isn't enough.
- **`new-identity` has two steps.** The first call changes nothing and prints the ID of the current key. The second call needs this ID.
  After the change the ID is wrong, so a repeated command changes nothing.
- **The service must be stopped.** It has the keys in memory. The commands look for other connections of the role `federation` in Postgres and refuse when
  they find one.
- **The domain is an argument.** It must be equal to `FEDERATION_DOMAIN` and to the domain in the database.
- **A new identity has one row in `instance_key`.** The document then has no older key.
- **`accept-key` looks for a proof first.** A proof is a chain of valid signatures that starts at the current key of the database: the row `NEXT` in
  the own database, or the published document. A document without the key of the database is no proof, because everybody who controls the web host can
  write it. A row `NEXT` without a valid signature is no proof either. Without a proof, the command needs the ID of the key as a confirmation, and
  the document has only this key. The output says that each user of another instance decides (P-053).
- **`accept-key` is only for the own key.** For the new key of another instance, each user decides with `ConfirmNewLock` (P-053). No administrator
  can decide for the users.
- **A replaced key never comes back.** The table `replaced_key` has each key that a rotation, `new-identity`, or `accept-key` replaced, also the
  next key of a rotation that `new-identity` ended. `accept-key` refuses these keys, and the message at the start doesn't recommend it for them.
- **`cancel-rotation` ends a waiting rotation when only its next key is lost.** The next key isn't a replaced key after it: when a static web server
  showed it to the friends, and somebody finds its file, `accept-key` still works.
- **The exit code 0 means that the service starts.** `accept-key` fails when the next key of a waiting rotation is lost.
- **No command and no rotation deletes a key.** A command copies `instance.key` to a new name first. Each new key moves an existing
  `instance.key.next` to `instance.key.next.replaced-1`. A rotation writes a warning about it, because friends can know the key.
- **A restore deletes all invite links.** A backup can have links that a user revoked or that somebody used later. `deploy/restore.sh` empties
  `friend_invite`, and the users make new links.
- **`backup-keys` never changes the database.** It runs no migration, because the service of an older version can run.
- **`FederationSettings.ownKeyRejected`** is true when the last error of each known instance is `NO_VALID_SIGNATURE`. Then the own key can be a
  replaced one, for example after the restore of an old backup. A successful call to one instance ends it.
  The contract has the first day in `own_key_rejected_since`. It has no time, as the last error of an instance (P-049).
- **A stop at any time loses nothing.** The order is: copies, `instance.key.next`, one transaction, then the move of the file. After a stop, the
  service starts, or the same command works again.
- **After both commands, the first call to each friend is due at once.** So the other instances load the document at the start and not after
  24 hours.
- **The number of the endpoints is at least the time of the last start (D-059).** So after a restore it is higher than each earlier number. The
  document shows this time to everybody.
- **A backup doesn't confirm itself.** `backup-keys` and `deploy/backup.sh` leave `instance_key.is_saved` as it is. The administrator confirms the
  backup with `PUT /admin/federation/key/backup`. After a rotation and after both commands, the value is false.
- **An update alone changes nothing for others.** Without a domain, the instance has no key, no port 8484, and the mode `OFF`. The first
  start with a domain creates the key, and the mode stays `OFF` until the administrator changes it. `FEDERATION_MODE` can set another first mode.
- **`deploy/backup.sh` starts the services again on each way out:** after an error, a signal, and a closed SSH session, also with `dash`. The last line
  says if the backup is complete. It starts the containers that ran before by their ID, so a missing image of a new service changes nothing.
- **The letter:** the migration V6 of `library` sets `friends_letter` for all accounts that exist. A new account never gets it. The removal doesn't change
  the sharing counter.

| Case | Test |
|---|---|
| Each combination of a database and key files, each refusal of a command, no private key in a log or in the output | `RestoreTest` |
| Two instances: a new identity, an old endpoint, an ended friendship, a replaced key, `accept-key` | `RestoredFriendsTest` |
| A cancellation before each step, and a failed write | `CanceledCallTest` |
| The upgrade of the databases of milestone 1, and the mode after the first start with a domain | `UpgradeTest` in `services/all-in-one` |
| The answers of port 8484 and the self-test in the mode `OFF` | `SelfTestTest` |
| The upgrade without an image of `federation`, a stopped backup, a restore | `deploy/backup-test.sh`, in the CI |
| The letter | `SharingMigrationTest`, `SharingRoutesTest` |

| For | Note |
|---|---|
| Web app | Show the letter when `friendsLetter` is true: friends exist now, what they see, and where the switches are. Call `removeFriendsLetter()` when the user puts it away. The in-memory gateway has no such account. |
| Web app | Until `backupConfirmed` is true, show the warning about the backup. While `rotationWaits` is true, a backup needs two files. `deploy/backup.sh` saves both. |
| Web app | While `ownKeyRejected` is true, show a clear hint: the friends reject the key of this instance, see "After a restore" in the guide. Don't start a rotation from this hint. |
| Web app | The settings can't start `new-identity`. Show the name of the guide. |
| F13 | The commands need the variables `FEDERATION_DB_*`, `FEDERATION_DOMAIN`, and `FEDERATION_KEY_FILE`, and the volume of the key. A new Compose file must have them too. |
| F13 | The scripts use `deploy/compose.yaml` and the names of its services. |

Security review 2 (F14) looks at these parts of F12:

| Part | Question |
|---|---|
| `KeyRepair.acceptKey` | Can somebody who controls the published document make the instance accept a key? The key must be in the own file, and the key of the database must have signed the way to it. |
| `KeyRepair.cancelRotation` | The command can't know if a static web server showed the next key. Is the warning enough? |
| `StoredKeys.endForGood`, table `replaced_key` | Does each way that replaces a key write it? A database from an old backup doesn't know the later keys. |
| The mode `OFF` with a domain | Does port 8484 show more than the general answers? The self-test announces one call. |
| `requireStoppedService` | A service that starts between the check and the change has the old key in memory. Is the check enough? |
| `KeyFile.keepCopies`, `KeyFile.writeBackup` | The mode of the files is 0600. Old private keys stay in the volume until the administrator deletes them. |
| `OwnKeys.saveEndpoint` | The document shows the time of the last start. |
| `deploy/backup.sh` | The backup isn't encrypted. It has the private key and the hashes of the passwords. |
| `InstanceKey.load` without a public key | It gives the private key to the generator of the JDK as its random bytes. |

### F6: the gateway and the HTTP client

The routes are in `gateway/friends` of `services/gateway`, and the client is `HttpFriendsApi.kt` in `shared/client`. The
suites `FriendsApiSuite` and `VisitApiSuite` pass on the real services without a difference to the in-memory gateway.
`FriendsFlowTest` in `services/all-in-one` has the tests that need two sessions, the bytes of an answer, or the database.

The suites don't compare these values, and they are different in memory:

| Value | Real services | In memory |
|---|---|---|
| `VisitPage.version` | 16 bytes as base64url | A hash of the text |
| `VisitPage.nextPage` | Encrypted bytes as base64url | A readable text |
| Addresses in `VisitedCover` | `/api/v1/friends/{friendId}/items/{itemId}/cover` | The address of the own cover, often a `data:` URL |
| The text of an error | From the service, or from `defaultMessage` in the gateway | From the in-memory gateway |

| For | Note |
|---|---|
| F5, F7 | Use `ApiErrorCode` and never the text of an error. |
| F5, F7 | When `federation` isn't available, `GET /friends` and a visit return 503 `SERVICE_UNAVAILABLE`, and the own library works. A cover then returns 503 `FRIEND_OFFLINE`. |
| F5, F7 | `FRIEND_LIBRARY_CHANGED` comes when the owner changes the library during each of the 3 starts of a visit. `FRIEND_LOCK_CHECK` comes during the recheck of a key. `VisitRefresh` tries again after both. |
| F5, F7 | `VisitApi.visit` has `onPage`, for example to show the progress. `VisitStep.sentAt` is the time of the request for `VisitRefresh.confirmed`. `VisitStore` in `shared/client` does it. |
| F5, F7 | A page can take 35 seconds. An account reads 2 pages at the same time, and a third one waits for up to 10 seconds. So cancel the request when the visitor leaves: the gateway then frees the place at once. |
| F5, F7 | A cover that isn't visible any more returns 404. An image element gets no reason: draw the generated look, and let the visit refresh close the room. |
| F5, F7 | An invite link starts with `GATEWAY_PUBLIC_URL`. When this value isn't the address in the browser, the link has another origin. |
| F8 | The gateway maps all reasons of `RoomClosed`, the new lock, and the letter "asks again" already. A condition or a letter that the gateway doesn't know is an error 500, because both services have the same release. An unknown value in a `SharedItem` isn't an error. |
| F8 | The gateway sends `document` without a change. After `NOT_FOUND`, it doesn't show the reason. |

### F17: friends follow-ups

The package builds the backend and the client for P-057, P-058, and P-060.

#### The own invite links

`Friends.invites` has each own link that didn't expire. `CreateInvite` returns the complete link one time, and no other call returns it.

| Field | Value |
|---|---|
| `id` | For `RevokeInvite`. It isn't a secret and isn't in the link. |
| `created_at`, `expires_at` | 7 days between them |
| `hint` | The last 4 characters of the code, so that the user finds the link in a chat. Absent for a link from before this version. |
| `state` | `OPEN` or `USED` |

| Case | Result |
|---|---|
| Revoke an open link | The row is deleted. The place is free for a new link at once. |
| Revoke a used link | `FAILED_PRECONDITION`, in the gateway 409 `INVITE_USED`. The friendship stays, and the link stays in the list as `USED`. To end the friendship, the user removes the friend. |
| Revoke a link of another user, a revoked, an expired, or an unknown link | `NOT_FOUND` with one text |
| The request arrived before the revoke, and the service didn't handle it yet | It becomes a normal request. |
| The revoke and the use run at the same time | Both take the lock of the account. The first one wins, and both users see the same result. |

A request with a revoked link gets the answer, the statements, and the time of a request with an unknown, used, or expired code (P-046).
The row is deleted or has no `key`, so the comparison never sees it.

#### The notice about a wrong key

`SentRequest.state` is `SENT` or `INVITE_NOT_VALID`. `Delivery` checks the link before the first try to send the request:

1. The key ID of the link is in the key list of the document: the request goes out.
2. It isn't in the list: the request stays `SENT`, and the instance loads the document again. The link can be newer than the last document.
3. Two documents don't have the key: the request ends with `INVITE_NOT_VALID`, and nothing went out.

**The two documents.** One document isn't enough, because a cache or a static host can show an old one. All of these must be true:

- The instance loaded both after the request, with at least 1 hour between them.
- Both are verified: the document isn't old data for the pin, no recheck of a key runs, and an endpoint has a proof.
- No document between them has the key. Each document with the key starts the count again, also one that isn't verified.

A failed load doesn't count, and it doesn't start the count again. `outbox.link_missed_at` has the time of the first document.
`KnownPeers.update` writes it with the result of each load, under the lock of the domain.

**After the first try**, the check never runs again (`outbox.is_tried`, stored before the call). The other instance can have the request, also
when its answer got lost. So the request stays `SENT`, and `CancelRequest` sends `EndFriendship`. When the instance has a new key without a
proof then, the request waits until the user confirms the lock, as each other request.

The notice is no oracle for P-046:

- It depends on two values only: the key ID in the link, which the sender has, and the public document, which everybody can read.
- The check comes before the first try to send the message and never uses an answer about the request. So the other instance can't influence it with data about the user.
- The result is the same for a user who exists, doesn't exist, declines, or blocks the sender.
- A link with the right key and a wrong, used, revoked, or expired code stays `SENT`, as each other request without success.
- The other instance sees only a load of its public document, as before each first contact. The load has no name of a user.

| Case | State for the sender |
|---|---|
| The key isn't in one document after the request | `SENT` |
| The key isn't in two documents with 1 hour between them, for each recipient | `INVITE_NOT_VALID` |
| An old document, and the right one within 1 hour | `SENT`, and the request goes out |
| The request went out one time, and the key of the instance changed later | `SENT` |
| Unknown user, decline, block, full list, no federation for the account | `SENT` |
| Wrong, used, revoked, or expired code | `SENT` |
| The instance isn't reachable, or an administrator there blocks the own instance | `SENT` |
| The instance has a new key without a proof | `SENT` with the new lock. After the user confirms the lock, `INVITE_NOT_VALID` for a link with the old key, when the request never went out |
| A link for a user on the own instance | `SENT`, or a friendship. The key in the link has no meaning there. The code decides. |

- The notice disappears with `CancelRequest`, a new request to the address, an acceptance, a block, or after 30 days. It counts in the 20
  requests of one day, but not in the 500 friends and requests.
- The code of the link isn't used, because the other instance never saw it.
- The in-memory gateway has the same two checks and the same rule for a letter. Its clock must move by 1 hour before the notice appears.
- When the request replaced an older one without a link, the letter about the older one stays at the recipient until it expires. Its acceptance finds
  no record. Then the recipient can send an own request.

#### The cover of a copy

`POST /friends/{friendId}/items/{itemId}/cover/copy` has no body. The gateway reads the cover with `VisitService.ReadFriendCover`, so the
friendship, the visibility, the signature, and the limits are the ones of a visit. It takes the large image, or the medium one when the large one has
more than 2 MiB. It gives the bytes to `CatalogService.UploadCover` and
returns the new `RecordCover`. The picture belongs to the visitor from then on, and the export of the visitor has it (P-196). The catalog stores nothing about
the friend. An image that isn't complete never
reaches the catalog.

#### Where the tests are

| Rule | Test |
|---|---|
| The list, the revoke, the races, the notice and each neighbor case, the migration | `InviteLinksTest` in `services/federation` |
| A false instance with the address of a link, before and after the use of the link | `InviteLinksTest`, `TransitionsTest` |
| The same statements and the same time for a revoked, used, expired, and unknown link, and for an open link of a user who is off or blocks the sender | `EqualWorkTest` |
| The routes | `FriendsRoutesTest`, `FriendCoverRouteTest` |
| The rules on one instance | `FriendsApiSuite`, `VisitApiSuite` |
| The steps of the copy | `WishlistCopyTest` |
| No search and no lookup returns a manual edition | `CatalogServiceTest.nobodyFindsAManualEdition` |
| Two real instances | `TwoInstancesTest` |

#### For security review 2

| Look at | Question |
|---|---|
| `Recipient.receive`, `ReceivedMessages.handleRequest`, `PeerKeys.confirms` | Is there another way from `SENT` with a link to a friendship without the key of the link? |
| `Friends.nextStep`, `isConfirmedBy` | The same for a letter that is there before the link |
| A letter from the address of a pending link | It looks like each other letter. Must it say that a link for this address has another key? |
| `Outbox.linkKeyId` | It is one more statement for each request. Is it the same for each recipient (P-046)? |
| `Outbox.checkLinks`, `Delivery.checkInvite` | Can a hostile host end a request faster than in 1 hour, or can the notice show something about the recipient? |
| A confirmed new lock after the first try | The request goes to the new key, also when the link has the old one. The user confirmed this key. |

### F8 and F10: limits

- One book with many long reviews can be larger than one page. The next page continues it with `more_reads`.
- A focus change and several tabs cause many reads. Answers with `unchanged` have their own limit.
- `RESOURCE_EXHAUSTED` has two reasons: `LIBRARY_TOO_LARGE` and `RATE_LIMITED`.
- The largest valid first message has 2,000 shelves and 100 statuses. The test with the largest valid answer checks it.
- The service can't count the connections of a client behind a proxy, and no proxy file limits them (D-F13-8). The limits for each source address in
  `federation` count the calls. The firewall of the server can limit the new connections.

### The suites of F1

The suites in `shared/client-testing` are the specification for F3, F4, F6, and F11. The in-memory gateway passes them.

| Suite | Rules | Runs on the real services in |
|---|---|---|
| `FriendsApiSuite` | The states on one instance, P-046, blocks, invite links | F6 |
| `VisitApiSuite` | The visit, hidden books, the switches, the version, the copy to the wishlist | F6 |
| `FederationAdminApiSuite` | The modes, the lists, the account switch, the backup of the key, the self-test | F11 |
| `AccountAdminApiSuite` | An account that is off or deleted, the link for a new password | A1 |

- The suites use one client and change the account with a sign-in. The first two need an instance without a domain.
- They can't measure the time of an answer. F4 needs its own test for the rule that the time is equal too (P-046).
- `SimulatedInstancesTest` in `shared/client` has the cases with another instance: the pause, "not available", and the new lock.
  `RemoteKeyTest` and `RemoteVisitTest` test the same cases with two real services.

### Other packages

| Package | Note |
|---|---|
| F7 | Compare the titles also after an import with a source key. |
| F11 | The self-test has its own result for split DNS. |
| F13 | [F12](#f12-backup-restore-new-identity-and-upgrade) has the notes for the deployment and for the web app. |

## References

- [RFC 9421: HTTP Message Signatures][rfc9421]. Section 3.2.1 has the duties of an application, 7.2.1 the coverage,
  7.2.2 the second use, and 7.2.8 the content.
- [RFC 9530: Digest Fields][rfc9530]
- [gRPC over HTTP/2][grpc-http2]: the format of a message
- [RFC 7033: WebFinger][rfc7033]
- [Public Suffix List][psl]
- [Matrix server-server API][matrix-s2s]
- [Mastodon: security][mastodon-security], [authorized fetch and its limits][authorized-fetch],
  [a failed follow between two servers][authorized-fetch-loop],
  [link previews from each instance][mastodon-stampede], [CVE-2023-42451][mastodon-cve]
- Tunnels: [frp][frp], [Tailscale Funnel][ts-funnel] and [its command line][ts-funnel-cli],
  [ngrok TLS endpoints][ngrok-tls], [ngrok gRPC][ngrok-grpc]
- Certificates: [challenge types][le-challenges], [CAA records][le-caa], [Caddy automatic HTTPS][caddy-https],
  [Caddy options][caddy-options]
- [nginx gRPC module][nginx-grpc], [Traefik gRPC][traefik-grpc], [Caddy reverse_proxy][caddy-proxy]
- [Cloudflare gRPC][cf-grpc], [Cloudflare Tunnel gRPC][cf-tunnel]
- [gRPC keepalive][grpc-keepalive]
- [buf breaking rules][buf-breaking]

[rfc9421]: https://www.rfc-editor.org/rfc/rfc9421.html
[rfc9421-profile]: https://www.rfc-editor.org/rfc/rfc9421.html#section-3.2.1
[psl]: https://publicsuffix.org/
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
[frp]: https://github.com/fatedier/frp
[ts-funnel]: https://tailscale.com/docs/features/tailscale-funnel
[ts-funnel-cli]: https://tailscale.com/docs/reference/tailscale-cli/funnel
[ngrok-tls]: https://ngrok.com/docs/universal-gateway/tls/
[ngrok-grpc]: https://ngrok.com/docs/using-ngrok-with/gRPC
[le-challenges]: https://letsencrypt.org/docs/challenge-types/
[le-caa]: https://letsencrypt.org/docs/caa/
[caddy-https]: https://caddyserver.com/docs/automatic-https
[caddy-options]: https://caddyserver.com/docs/caddyfile/options
[nginx-grpc]: https://nginx.org/en/docs/http/ngx_http_grpc_module.html
[traefik-grpc]: https://doc.traefik.io/traefik/user-guides/grpc/
[caddy-proxy]: https://caddyserver.com/docs/caddyfile/directives/reverse_proxy
[cf-grpc]: https://developers.cloudflare.com/network/grpc-connections/
[cf-tunnel]: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/use-cases/grpc
[buf-breaking]: https://buf.build/docs/breaking/rules/
