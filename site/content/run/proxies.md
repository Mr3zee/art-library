---
title: Reverse proxies and HTTPS
short: Reverse proxies
description: After this page, Caddy, nginx, or Traefik protects your instance with HTTPS.
---

A reverse proxy stands in front of the instance. It has the certificate, and it decides which paths are public. The repository has a complete setup for three of them. Each file on this page is the file that the tests of the project use: two instances talk to each other through each proxy.

| Proxy | Files for `COMPOSE_FILE` | Certificate |
|---|---|---|
| Caddy 2.11, the default | `compose.yaml:compose.server.yaml` | From Let's Encrypt, without a setting |
| nginx 1.28 | `compose.yaml:compose.server.yaml:proxies/nginx.yaml` | Your own files |
| Traefik 3.8 | `compose.yaml:compose.server.yaml:proxies/traefik.yaml` | From Let's Encrypt, or your own files |

The tests use their own certificates. So nobody tested a certificate from Let's Encrypt yet.

Set `COMPOSE_FILE` in `deploy/.env`, and start the instance again:

```sh
docker compose up --detach --wait
```

## Caddy

You need no more than the settings of [On a server](server.md). This file has the rules:

```text file=deploy/proxies/Caddyfile
```

To add your own lines to both addresses, mount a file into the directory `/etc/caddy/site.d`. [At home](home.md) uses this for its certificate.

## nginx

nginx gets no certificate by itself. Put `fullchain.pem` and `privkey.pem` into one directory, for example with certbot, and name it in `deploy/.env`:

```ini
COMPOSE_FILE=compose.yaml:compose.server.yaml:proxies/nginx.yaml
TLS_DIRECTORY=/etc/art-library/tls
```

After each renewal of the certificate, load it again:

```sh
docker compose exec proxy nginx -s reload
```

```text file=deploy/proxies/nginx.conf.template
```

## Traefik

```ini
COMPOSE_FILE=compose.yaml:compose.server.yaml:proxies/traefik.yaml
```

Traefik gets a certificate from Let's Encrypt on port 443. To use your own files, set `TLS_DIRECTORY` as for nginx, and run `docker compose restart proxy` after a renewal.

```yaml file=deploy/proxies/traefik.yaml
```

```text file=deploy/proxies/traefik-routes.yaml
```

## A proxy that you have already

Connect it to the network `proxy` of the instance. It then reaches `art-library-web:8480` for the web app and `art-library-federation:8484` for the calls of other instances. Take one of the files above as the model. These rules matter:

1. **Trust only the address of the proxy.** Set `GATEWAY_TRUSTED_PROXIES` and `FEDERATION_TRUSTED_PROXIES` to it, never to a complete network. Without this, all readers share one limit for wrong passwords, and one stranger can lock everybody out.
2. **Replace the header `X-Forwarded-For`** with the address of the client. Caddy and Traefik do it. In nginx, write `$remote_addr`, and never `$proxy_add_x_forwarded_for`.
3. **Open only two paths on port 443:** `/.well-known/art-library`, and `/artlibrary.federation.v1.*`.
4. **Use HTTP/2 without TLS to port 8484**, and pass the trailers. The signature of an answer is there.
5. **Never open port 8481, 8482, or 8483.** These services trust each caller.
6. **Write no access log.** It has the address and the time of each visit of a friend.
7. **Don't compress and don't cache `/api/`.** The gateway compresses what is safe to compress.
8. Permit 4 MB for a request to the web app. Otherwise the upload of a cover fails.

Start only the services, without the proxy of the project:

```sh
docker compose up --detach --wait gateway
```

Cloudflare Tunnel with a public host name doesn't work for the calls of other instances, because it doesn't support gRPC.
