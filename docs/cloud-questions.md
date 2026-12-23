# Questions for the hosted instance

These answers change the plans in [Hosted instance](cloud.md) and [Observability and administration](observability.md). The
first option of each question is the recommendation, and the plans use it until the stakeholder answers. Prices are without VAT,
checked on 2026-12-23.

On 2026-12-24 the stakeholder answered Q1 (P-078: the first public instance, much later), Q9 (P-079: option A), and
Q11 (P-080: option A). The other questions wait until the work on the hosted instance starts.

## Q1. When does the hosted instance open?

| Option | Consequence |
|---|---|
| **A. After the second security review of federation (F14)** | Users get friends on other instances from the first day. The instance is also the first partner in the internet trial (F15). |
| B. Earlier, as a solo library with federation off | Feedback sooner. The domain must be final, and C1, C2, and C6 come before the other work. |
| C. Only as a private test for the stakeholder and some friends | No legal work and low risk. No public instance. |
| D. Never | Only self-hosting. The plan for two processes isn't needed. |

## Q2. What is the most that the instance can cost each month?

| Option | Consequence |
|---|---|
| **A. €60** | One server with 8 GB, separate services, and backups: €43 to €49, and a reserve |
| B. €35 | One server with 4 GB and the all-in-one image: €30 to €33. A flood of calls can stop the own libraries. |
| C. €140 | k3s on three servers: €114 to €131. No outage when one server fails, after the packages N1 to N8. |

## Q3. Who is the operator, and what is the domain?

The domain can't change later, because each address of a user has it. The law needs a responsible person or company.

| Option | Consequence |
|---|---|
| **A. The stakeholder as a person, with a new domain only for the instance** | Fast. The name and a postal address can be public in an imprint. The liability is personal. Ask a lawyer before the first public account. |
| B. An association or a company | Less personal liability. It costs money and time each year. |
| C. The stakeholder as a person, only for invited people that they know | Fewer duties are likely, but not certain. No public registration. |

## Q4. Who can register?

| Option | Consequence |
|---|---|
| **A. Invite only. The administrator makes each invite.** | No spam. The number of users grows slowly. The mode exists today. |
| B. Invite only, and each user gets 3 invites | Friends can bring friends. It needs a small change in `library`. A bad account leads to its inviter, so the instance stores who invited whom. |
| C. Open | Growth without work for each account. It needs C1, C8, and a person who handles abuse each day. |

## Q5. Who runs the database?

Hetzner has no managed Postgres.

| Option | Consequence |
|---|---|
| **A. Postgres on the server, with own backups** | No extra cost. The maintainer does the monthly restore drill. |
| B. Ubicloud, in a German data center | $19.54 or $78 more each month. Restores to a point in time are part of the service. One more company in the privacy notice. |

## Q6. Where does the telemetry of the hosted instance go?

| Option | Consequence |
|---|---|
| **A. Grafana Cloud, free plan, region Germany** | €0. Alerts work when the server is down. A US company processes telemetry without user names, addresses, or books. Domains of other instances can be in error lines. |
| B. An own Grafana stack on a second server | €17 to €20 more each month, and more work. No third party, but the alert for an outage still needs an external check. |
| C. Only logs on the server and an external check | €0 and no third party. The search for a cause takes longer. |

## Q7. How does an urgent alert reach you?

| Option | Consequence |
|---|---|
| **A. A push message on the phone through the Grafana app, and e-mail for the rest** | Free with Q6 A. At most 3 persons. |
| B. A message in Telegram or another messenger, and e-mail | One place for all. The messenger gets the names of the alerts. |
| C. Only e-mail | No calls at night. An outage at night lasts until the morning. |

## Q8. Is there a public status page?

| Option | Consequence |
|---|---|
| **A. A small static page on another host, changed by hand** | Users see planned work and long outages. The page works when the server is down. |
| B. An automatic page with the availability | It shows each short outage. One more service. |
| C. None | Users write to the contact address. |

## Q9. What can an administrator do with an account?

This is a product decision for all instances. The friends and the books of an account stay hidden in each option.

| Option | Consequence |
|---|---|
| **A. Turn off, delete, and make a one-time link for a new password** | Enough for abuse, data requests, and a forgotten password. With the link, an administrator can take over an account. The user sees a letter about it. |
| B. Turn off and delete | No takeover through the app. A forgotten password loses the library. |
| C. The same as A, and users can store an e-mail address for a new password | Users help themselves. The instance needs a mail service, and it stores addresses. |

## Q10. What are the limits for one account on the hosted instance?

A self-hoster has no new limit by default.

| Option | Consequence |
|---|---|
| **A. 20,000 books, 500 shelves, 1,000 own covers with 500 MB together** | The numbers are far below the limits for friends (200,000 books, 2,000 shelves). One account can't fill the disk. |
| B. Lower limits, for example 5,000 books and 100 MB | More accounts for the same money. Some collectors don't fit. |
| C. No limits, and the administrator looks at the disk | No work now. One account can stop the instance. |

## Q11. Does an instance look for new versions?

| Option | Consequence |
|---|---|
| **A. No. The settings drawer shows the version and a link to the releases.** | No instance calls the project. A self-hoster can miss a security update. |
| B. A switch in the settings drawer, off by default | The administrator decides. The host of the release list sees the address of each instance with the switch on. |
| C. A check each week, on by default | Most instances learn about updates. It breaks the rule that no instance calls the project by itself. |

## Q12. In which Hetzner location does the instance run?

| Option | Consequence |
|---|---|
| **A. Helsinki** | The lowest price: €30.49 for the server. Finland is in the EU. |
| B. Nuremberg | €35.99 for the server. The data is in Germany, and the way to users in central Europe is shorter. |
