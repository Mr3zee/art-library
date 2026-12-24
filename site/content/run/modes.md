---
title: Off, home network, or internet
short: The three modes
description: After this page, you know what each setup opens, and to whom.
---

An instance is closed by default. You decide in three steps who can reach it.

| | Off | Home network | Internet |
|---|---|---|---|
| Who opens the web app | Only the computer itself | Each device at home or in your VPN | The same. Others only if you allow it. |
| Contact with other instances | No | No | Yes, after you turn it on |
| Reverse proxy with HTTPS | No | Yes | Yes |
| Domain | No | A name in your home network | A domain of your own on the internet |
| Open ports of the computer | None | 443, 80, and 8443, for the home network only | 443 and 80 for everybody, 8443 for the home network only |
| Guide | [Quick start](quick-start.md) | [At home](home.md) | [On a server](server.md) |

## Off

This is the quick start. Docker opens the ports on `127.0.0.1` only, so another device can't connect. Without `FEDERATION_DOMAIN`, the instance has no key, and it answers no other instance.

## Home network

A reverse proxy gives the web app an address with HTTPS: `https://library.example:8443`. Your router doesn't forward any port, so nobody from outside reaches it. You can use it on the way too, through a VPN to your home.

## Internet

Other instances reach two paths of port 443:

| Path | Content |
|---|---|
| `/.well-known/art-library` | The public document: the domain, the public key, and the address of the instance |
| `/artlibrary.federation.v1.*` | The calls of other instances. Each one must have a valid signature. |

Each other path answers with 404. The web app stays on port 8443 for your home network.

> [!WARNING]
> Don't use this mode with data that matters to you yet. The project has not finished the second security review, and there was no trial on the internet. The guide exists so that you can prepare.

Even with a domain, the contact stays off until you turn it on. Then you choose:

| Mode | Who can send a friend request to your readers |
|---|---|
| `OFF` | Nobody on another instance. Friends on your own instance still work. |
| `ALLOWLIST` | Only the instances on your list |
| `OPEN` | Each instance, except the ones that you block |

[Turn on the contact](server.md#7-turn-on-the-contact) has the commands. In all modes, a visitor must be an accepted friend of the reader.

## Limits for other instances

The service protects itself. You can't change these numbers with a setting:

| What | Limit |
|---|---|
| Calls from one instance | 600 in 1 minute |
| Friend requests from one domain | 60 in 1 hour |
| Friend requests from one of your readers | 20 in 1 day |
| Friends and sent requests of one reader | 500 |
| Calls with a wrong signature from one address | 60 in 1 minute |
