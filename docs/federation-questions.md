# Questions for friends and federation

These product decisions change the design in [Friends and federation](federation.md). The first option of each question
is the recommendation, and the design uses it. The stakeholder decides.

## Privacy

### Q1: Do friends see the wishlist cart?

| Option | Consequence |
|---|---|
| **A. Yes, and the owner can hide it (recommended)** | The room looks complete. A friend can find a gift. |
| B. No, and the owner can show it | A new visitor sees a room without the cart. Many owners never find the switch. |
| C. Always | One switch less. A user who plans a private purchase has only the switch of Q3. |

### Q2: What do friends see of a read?

| Option | Consequence |
|---|---|
| **A. Everything. The owner has three switches for the library: ratings, dates, reviews (recommended)** | It agrees with "as the owner arranged it". Before the first friendship, the app shows the switches one time. |
| B. Ratings only. Dates and reviews are off until the owner turns them on | The safest start. Most library cards that a visitor opens are nearly empty. |
| C. Everything, without switches | The simplest version. A user with private notes in the reviews can't have friends. |
| D. A switch for each single read | The most control. Each line of the library card needs one more object. |

### Q3: Can the owner hide a single book?

| Option | Consequence |
|---|---|
| **A. Yes. Friends don't see the book, a gap, or a number (recommended)** | One sensitive book doesn't prevent a friendship. The books on the shelf stand closer together for the visitor. |
| B. Yes, for a complete shelf only | Simpler. The owner must move a book to a private shelf, and this changes the own arrangement. |
| C. No | The owner has to delete the book or have no friends. |

## Friendship

### Q4: How does a user find a friend?

| Option | Consequence |
|---|---|
| **A. By address, or by an invite link that works one time for 7 days (recommended)** | The link accepts the friendship at once. It is needed in practice for the long names of Q10. The friend pastes it into the own room. |
| B. By address only | One way to learn. Long names are hard to type, and each request needs an answer. |
| C. By invite link only | No unwanted requests from strangers at all. Two users can't connect with only an address. |

There is no search and no list of users in any option.

### Q5: What does the sender learn when a request has no success?

| Option | Consequence |
|---|---|
| **A. Nothing. The request stays "sent" and expires after 30 days, for a decline, a block, and an unknown address (recommended)** | Nobody can test which users exist, and a decline causes no conflict. A typing error in the address stays hidden, so the app reminds the user to check it. |
| B. The sender sees a decline, but no difference between a block and an unknown address | Clearer for friends. The user who declines must expect a question. |
| C. The sender sees all reasons | The best help for typing errors. Each instance can collect the user names of all other instances. |

A user who removes or blocks a friend is not named in any option. The friend only disappears.

### Q6: What can a visitor do in the room?

| Option | Consequence |
|---|---|
| **A. Move the shelves, take a book, open it, and read the card (recommended)** | The room feels real, and nothing changes for the owner. |
| B. A, and put a copy of the book on the own wishlist cart | A useful action between friends. It needs one more call in the own catalog, but no change in the contract. It can follow later. |
| C. Only look, without opening books | Less work. Reviews and dates aren't visible, so Q2 has no use. |

### Q7: Which object holds the friends and the new requests?

| Option | Consequence |
|---|---|
| **A. A door with a mail slot. Letters on the floor are requests, and the address book next to the door has one card for each friend (recommended)** | One place for "visit", "return home", and "request". The room needs space for a door. |
| B. A box with calling cards on the desk. A new card on top is a request | Small, and it fits into the room of today. A visit has no natural movement. |
| C. A board with keys. Each friend is a key on a hook | A strong picture for access: to remove a friend is to take the key back. A request needs a second object. |

The notice is quiet in all options: no number, no sound, and no e-mail.

### Q8: Does the owner learn about visits?

| Option | Consequence |
|---|---|
| **A. No (recommended)** | Not a social network. The administrator of the owner's instance can still find the calls in the log, without names. |
| B. The owner sees the last visit of each friend | The visitor is watched. Each visit then writes data. |
| C. The visitor decides | One more switch that needs an explanation. |

## Instances

### Q9: Who can use the relay of the hosted cluster?

| Option | Consequence |
|---|---|
| **A. Everyone with a token that the project gives away for free, with a monthly limit (recommended)** | Abuse stays small, and a token can be blocked. Somebody has to give out the tokens. |
| B. Everyone, without a token | The easiest setup at home. The relay becomes a target for abuse. |
| C. Only users of the hosted instance or payers | It can pay for itself. The promise "self-hosted instances are equal" gets weaker. |
| D. No public relay. Only the software | No operating cost. Most home servers can't have friends on other instances. |

### Q10: Which address does an instance without its own domain have?

| Option | Consequence |
|---|---|
| **A. A long name under the relay with the ID of its key, for example `kim@home-k7q2mzt4xbwac5vqr3n6bodhya.relay.example` (recommended)** | Free and at once. The relay can't act as the instance. The name is ugly, and it ends with the relay. |
| B. None. Federation requires an own domain, and the relay only carries the data | Short names that never depend on the relay. Each home user must buy and set up a domain. |
| C. A short name under the relay, for example `kim@home.relay.example` | Nice names. The operator of the relay can take the place of the instance at the first contact. This breaks the rule that a relay can't forge data. |

### Q11: What can an administrator control?

| Option | Consequence |
|---|---|
| **A. The instance: off, open, or allowlist. And federation on or off for each account (recommended)** | A family can keep the accounts of children inside the instance. The administrator sees no friends. |
| B. The instance only | Less work. One account with a problem forces the administrator to turn off everything or to delete the account. |
| C. A, and the administrator accepts each friendship with another instance | Full control. The administrator sees who is friends with whom. |

### Q12: Who decides after the key of another instance changes without proof?

It happens after the loss of a key, or when a domain has a new owner.

| Option | Consequence |
|---|---|
| **A. Each user, for each friend (recommended)** | The user can ask the friend on another channel. The question is rare, but it needs a good text. |
| B. The administrator, one time for the instance | Fewer questions. The administrator usually doesn't know the other person. |
| C. Nobody. The friendships end | The safest option. A lost key costs all friendships on both sides. |
