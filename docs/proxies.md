# Proxies

This draft guide is about the reverse proxy in front of an instance. The proxy ends TLS and opens two paths to the internet. Caddy is the default
of [Run an instance](run-an-instance.md).

| Proxy | Works | Files | Certificate |
|---|---|---|---|
| Caddy 2.11 | Yes | `deploy/compose.server.yaml`, `deploy/proxies/Caddyfile` | From Let's Encrypt, without a setting |
| nginx 1.28 | Yes | `deploy/proxies/nginx.yaml`, `deploy/proxies/nginx.conf.template` | Your own files in `TLS_DIRECTORY`, for example from certbot |
| Traefik 3.8 | Yes | `deploy/proxies/traefik.yaml`, `deploy/proxies/traefik-routes.yaml` | From Let's Encrypt, or your own files in `TLS_DIRECTORY` |
| nginx before 1.25.1 | Not tested | | It doesn't have the line `http2 on`. |
| Cloudflare proxy with the gRPC switch | Not tested | | Cloudflare can read the traffic. |
| Cloudflare Tunnel with a public host name | No | | Its documentation excludes gRPC. |
| A proxy with HTTP/1.1 to `federation` | No | | gRPC needs HTTP/2 and trailers. |

`deploy/two-instances-test.sh --proxy caddy`, `nginx`, or `traefik` checks each proxy with "Yes". Two instances become friends through it. The test
uses its own certificates, so **no test covers a certificate from Let's Encrypt**.

## Use nginx or Traefik

Add the file to `COMPOSE_FILE` in `deploy/.env`:

```sh
COMPOSE_FILE=compose.yaml:compose.server.yaml:proxies/nginx.yaml
TLS_DIRECTORY=/etc/art-library/tls
```

`TLS_DIRECTORY` has `fullchain.pem` and `privkey.pem`. After a renewal of the certificate, run `docker compose exec proxy nginx -s reload`, or
`docker compose restart proxy` for Traefik.

## What a proxy must do

| Rule | Without it | Caddy | nginx | Traefik |
|---|---|---|---|---|
| HTTP/2 from other instances, and HTTP/2 without TLS to port 8484 | No call works. | `h2c://` | `http2 on`, `grpc_pass grpc://` | `h2c://` |
| Pass the trailers | Each answer counts as unsigned. The self-test shows `ANSWER_NOT_SIGNED`. | Yes | Yes, with `grpc_pass` | Yes |
| At most 16 KiB of headers | `federation` announces a limit of 32 KiB and closes the connection above it. A proxy that ignores the limit and uses one connection for several callers then ends the calls of all of them. The three proxies don't do this, also without their own limit. | `max_header_size 16KB`, which is also the default | `large_client_header_buffers 4 4k` | `http.maxHeaderBytes`. The default is 1 MB. |
| Replace `X-Forwarded-For` with the address of the client | All callers share one limit, or a stranger selects its address. | Default | `$remote_addr`, never `$proxy_add_x_forwarded_for` | Default |
| Send a stream on at once, and wait 30 seconds for a message | A visit to a large library fails. | Default | Default | Default |
| No access log | The log has the address and the time of each visit. | Default. The Caddyfile also turns off the log of failed requests. | `access_log off`, `error_log crit` | Default, with the log level `ERROR` |
| Remove `X-Real-IP` and `Forwarded` of the client | Nothing today, because no service reads them. A later version could trust them. | `header_up -…` | `proxy_set_header … ""` | Traefik replaces `X-Real-IP` and passes `Forwarded`. |
| Answer only for the name of the instance | Another host name gets the document. | Default | A `default_server` with `ssl_reject_handshake` | `Host` in each `rule` |
| Only two paths on port 443 | An internal service, or the sign-in page, is public. | `handle` | `location` | `rule` |
| 4 MiB for a request to the web app | The upload of a cover fails. | Default | `client_max_body_size 4m` | Default |

The two paths:

| Path | Goes to |
|---|---|
| `/.well-known/art-library` | The gateway, port 8480 |
| `/artlibrary.federation.v1.*` | `federation`, port 8484 |

**Never open port 8483, 8482, or 8481.** These services trust each caller.

**No file limits the connections of one client.** `federation` limits the calls of each source address, but it can't count connections, because it
sees only the proxy. When one client opens too many, limit the new connections of each address in the firewall of the server, in the chain
`DOCKER-USER`. nginx also has `limit_conn`. Caddy has no such limit in the standard build.

## Compression

The gateway compresses its large answers itself: the library, the visits, the search for books, and the files of the web app. The proxy needs no setting
for it, and the three files switch no compression on.

- Pass the headers `Accept-Encoding`, `If-None-Match`, `ETag`, and `Vary` without a change. All three proxies do this by default.
- **Don't compress `/api/` in the proxy.** Some answers have an invite link or a password link. The gateway sends them without compression, because the
  size of a compressed answer can help an attacker to guess a secret (the attack BREACH).
- For nginx, add `proxy_http_version 1.1` to the `location` of the web app. With HTTP/1.0, the default of nginx 1.28, the gateway sends everything without
  compression.
- When your proxy compresses the other paths, nothing is compressed twice: `gzip` of nginx, `encode` of Caddy, and `compress` of Traefik skip an answer
  that has a `Content-Encoding` already.
- Don't switch on a cache in the proxy for `/api/`. The gateway sends `no-store` for all data, and `private` for covers.

## A proxy that you have already

- Set `GATEWAY_TRUSTED_PROXIES` and `FEDERATION_TRUSTED_PROXIES` to the address of the proxy, as the services see it. Never use a complete network.
- The services need a network that the proxy reaches. In `compose.server.yaml`, this is the network `proxy`. The names there are `art-library-web`
  and `art-library-federation`. A container in this network reaches only the ports 8480 and 8484. The internal port 8483 listens only in the default
  network of the project, so never connect your proxy to that one.
- To use only the services of `compose.server.yaml`, name them: `docker compose up --detach --wait gateway`. Then the container `proxy` doesn't start.
- Then run the self-test. It calls your instance through the real proxy.
