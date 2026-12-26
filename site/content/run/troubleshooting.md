---
title: Troubleshooting
description: After this page, you can find the cause of the most common problems.
---

Start with these two commands. The first one shows which service isn't healthy. The second one shows its last messages:

```sh
docker compose ps
docker compose logs --tail 50 gateway
```

## The start

### Port is already allocated

Another program uses the port. Change `GATEWAY_PORT` or `POSTGRES_PORT`, see [Quick start](quick-start.md#if-port-8480-is-in-use).

### The service check-passwords didn't complete

With `compose.server.yaml`, a password in `.env` is empty or one of the simple defaults. This command names it:

```sh
docker compose logs check-passwords
```

### Password authentication failed

You changed a password in `.env`, but the database still has the old one. It reads `.env` only when it creates its data. Set the new password there too, here for `library`. The second command asks for it:

```sh
docker compose up --detach --wait postgres
docker compose exec postgres psql --username postgres --command '\password library'
```

### Pool overlaps with other one on this address space

Another Docker network has the addresses of the proxy. Set `PROXY_SUBNET`, `PROXY_RANGE`, and `PROXY_ADDRESS` to a free network, all three together.

### Another process already uses the database

Both setups run: the four services and `all-in-one`. Stop everything, and start only one:

```sh
docker compose --profile all-in-one down
```

### Network is still in use

`docker compose down` leaves the container `all-in-one` running. Use the command above, with the profile.

### A container stops with the code 137 or 3

It needs more memory. Raise its [limit](settings.md#memory-limits).

## The web app

### The library needs a graphics card

The room is a 3D picture. A browser that draws it without the graphics card is too slow for it, so it shows this note. Any graphics card works, also the one inside the processor. Switch it on in the browser:

- **Chrome and Edge**: open Settings, then System. Turn on "Use graphics acceleration when available". Then restart the browser.
- **Firefox**: open Settings, and search there for "performance". Check "Use recommended performance settings". Then restart the browser.
- **Safari**: it has no switch. Update macOS, then restart the computer.

The note is still there? Then look for one of these causes:

- The driver of the graphics card is old. Update the system or the driver. In Chrome, the page `chrome://gpu` shows what the browser uses. In Firefox, it is `about:support`, in the section Graphics.
- The browser runs in a virtual machine or over a remote desktop. Open the library in a browser on the computer in front of you.

### The page doesn't open from another device

After the quick start, only the computer of the instance reaches the web app. That is on purpose. See [At home](home.md).

### The sign-in works on the computer, but not through the proxy

With `https` in `GATEWAY_PUBLIC_URL`, the browser keeps the sign-in only over HTTPS. Use the address of the proxy, `https://library.example:8443`. The setting must have the address that you really use.

### Everybody gets "Too many attempts"

The gateway doesn't know your proxy, so all readers count as one address. Its log then has the words `Unknown proxy?`. Set `GATEWAY_TRUSTED_PROXIES`, see [Reverse proxies](proxies.md#a-proxy-that-you-have-already).

### The catalog finds no books

The instance must reach `openlibrary.org` on the internet. The log of the service has the reason:

```sh
docker compose logs --tail 50 catalog
```

## Other libraries refuse the key

The tag of the brass key says "Key refused", and a letter in the room says the same. All other libraries that yours knows refuse the key of your instance. Most likely, the instance runs with an old key, for example from an old backup.

1. Look for a newer copy of the key: on the old computer, in a newer backup, or in a directory that `backup-keys` made.
2. If you find one, stop `federation`, put the file in place of `instance.key` in the volume `federation-key`, and run `accept-key`.
3. If no newer copy exists, run `new-identity`. Then each friend on another instance must confirm the new key.

[The key of the instance](backup.md#the-key-of-the-instance) has the commands.

## The self-test

The [self-test](server.md#6-test-the-connection) checks the way from the internet to your instance.

| Check | Result | What to do |
|---|---|---|
| `DNS` | `NO_ADDRESS`, `FORBIDDEN_ADDRESS` | Correct the A record and the AAAA record. Until then, the other checks don't run and show `DNS_NOT_OK`. |
| Each check | `PRIVATE_ADDRESS` | Your own network answers with a private address. Run the command in `outsideCommand` from another network. |
| Each check | `NO_CONNECTION`, `TIMEOUT` | The port is closed, or your router can't reach its own public address. Try the command in `outsideCommand` too. |
| `DOCUMENT` | `MODE_OFF` | The contact is off. This is fine until you [turn it on](server.md#7-turn-on-the-contact). |
| `DOCUMENT` | `HTTP_STATUS`, `DOCUMENT_NOT_VALID` | Another web server answers on port 443. |
| `DOCUMENT` | `OTHER_KEY`, `OTHER_ENDPOINT` | The copy of the document on your website is old. Publish it again. |
| `CERTIFICATE` | `CERTIFICATE_NOT_VALID`, `CERTIFICATE_EXPIRED` | Read `docker compose logs proxy`. Most likely, port 443 isn't open, or DNS has another address. |
| `HTTP2` | `NO_HTTP2` | The proxy doesn't accept HTTP/2. |
| `SIGNED_CALL` | `WRONG_SERVICE` | The path `/artlibrary.federation.v1.` doesn't go to port 8484. |
| `SIGNED_CALL` | `ANSWER_NOT_SIGNED` | The proxy drops the trailers. Use a proxy from [this list](proxies.md). |
| `SIGNED_CALL` | `REQUEST_REJECTED` | The proxy changes a header or the message. |
| `INTERNAL_PORT_CLOSED` | `INTERNAL_INTERFACE_PUBLIC` | **Close port 443 at once.** The proxy opens an internal service to everybody. |
| `SOURCE_ADDRESS` | `PROXY_NOT_TRUSTED`, `CLIENT_NOT_NAMED` | `FEDERATION_TRUSTED_PROXIES` must have the address of the proxy, and the proxy must set `X-Forwarded-For`. |
| `SOURCE_ADDRESS` | `SHARED_SOURCE` | A tunnel hides the addresses. See [Behind a tunnel](server.md#behind-a-tunnel-or-with-a-website-on-the-domain). |
| `CLOCK` | `CLOCK_SKEW` | Correct the clock of the computer. Two instances can differ by 5 minutes at most. |
| `CAA_RECORD` | `NO_CAA_RECORD`, `CAA_WITHOUT_ACCOUNT` | Only a warning. See [Allow only your own certificates](server.md#allow-only-your-own-certificates). |
| `WEB_APP_PRIVATE` | `WEB_APP_PUBLIC` | A warning: the sign-in page is on the public address. Correct `WEB_APP_ADDRESS` and the firewall. |
