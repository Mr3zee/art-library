# Behind a home router or a tunnel

This draft guide is for an instance at home. It adds to [Run an instance](run-an-instance.md). **The project tested no router and no tunnel yet.**

The project has no relay, and your instance uses no service of the project. Other instances must reach port 443 of your domain. There are two ways:

| Way | Use it when |
|---|---|
| [A port forward](#a-port-forward-in-the-router) | Your home has a public address, and you can configure the router. |
| [A tunnel to a rented server](#a-tunnel-to-a-rented-server) | Your provider shares one address between customers (CGNAT), or you can't configure the router. |

To find out: compare the address in the status page of your router with the one that a "what is my IP address" page shows. When they differ, you
need the tunnel.

## A port forward in the router

1. Give the computer a fixed address in your home network, for example `192.168.1.10`.
2. Forward the TCP port 443 of the router to port 443 of this address. For the redirect from HTTP, forward port 80 too.
3. **Never forward the ports 8443, 8480, and 15432.**
4. Set `WEB_APP_ADDRESS=192.168.1.10`, never your public address.
5. Let the DNS record of your domain follow your address. Many routers can do this ("dynamic DNS").

**Your own domain from inside.** Many routers don't connect their own public address from inside. Then the self-test shows `NO_CONNECTION`, and
`https://books.example.org:8443` doesn't open. Add the name with the private address to the DNS server of your home network. The self-test then
shows `PRIVATE_ADDRESS`, so run the command in `outsideCommand` from another network, for example with a phone.

A rotation of the key needs the own document. When the instance can't load it from inside, the rotation fails. Correct the DNS server first.

## A tunnel to a rented server

A small rented server gets the connections and sends them through the tunnel to your home:

```
other instance ──443──▶ rented server ──WireGuard──▶ Caddy at home ──▶ federation
```

- The rented server forwards the bytes and doesn't end TLS. It has no certificate, so it can't read the traffic.
- Your home opens the tunnel, so the router needs no change.
- A tunnel product that ends TLS can read each visit. Cloudflare Tunnel with a public host name doesn't support gRPC, so it doesn't work.

### Example with WireGuard and nginx

The rented server has the address `203.0.113.7`, and `10.8.0.1` in the tunnel. The computer at home has `10.8.0.2`.

1. Set the DNS record of your domain to `203.0.113.7`.
2. Connect the two computers with [WireGuard](https://www.wireguard.com/quickstart/). At home, set `PersistentKeepalive = 25`, so that the router
   keeps the connection open.
3. On the rented server, install nginx with its `stream` module. Add this to `nginx.conf`, next to the block `http`:

   ```nginx
   stream {
       server {
           listen 443;
           listen [::]:443;
           proxy_pass 10.8.0.2:443;
           # The address of the caller for the proxy at home.
           proxy_protocol on;
           # It has the address and the time of each visit.
           access_log off;
       }
   }
   ```

4. On the rented server, open only port 443 and the port of WireGuard. For SSH, use the address in the tunnel, or allow port 22 only from your own
   address. **Test the new way with SSH before you close the port,** or you lose the access to the server.
5. At home, change `deploy/proxies/Caddyfile` as in the next section.

[frp](https://github.com/fatedier/frp) with a proxy of the type `tcp` is another way. Its option `transport.proxyProtocolVersion = "v2"` sends the
address of the caller.

### The address of the caller

`federation` has limits for each source address. Behind a tunnel, all calls come from the tunnel. Then one stranger can use up the limit of all
friends, and the self-test shows `SHARED_SOURCE`. The PROXY protocol brings the real address to your home. In the block `servers` of the Caddyfile,
add:

```
listener_wrappers {
	proxy_protocol {
		allow 10.8.0.1/32
	}
	tls
}
```

- With Docker, Caddy can see another address for the tunnel, for example the one of the Docker network. Look at the self-test after the change.
- Only the tunnel may reach port 443 at home. A caller from an address in `allow` can select its source.

Without the PROXY protocol, set `FEDERATION_SOURCE_LIMITS=off`. The limit for all callers together stays, and one stranger can use it up.

## The domain is a website already

The address of your users can have a domain whose website runs on another server. Then only the document is there, and the calls go to your home:

| Setting | Example |
|---|---|
| `FEDERATION_DOMAIN` | `example.org` |
| `PUBLIC_HOST` | `books.example.org`, with a DNS record to your home or to the tunnel |
| `FEDERATION_PUBLIC_ENDPOINT` | `books.example.org:443` |

Publish the document of your instance at `https://example.org/.well-known/art-library`, without a redirect. This command prints it, after the sign-in of
[the self-test](run-an-instance.md#6-test-the-connection):

```sh
curl --cookie "$cookies" http://localhost:8480/api/v1/admin/federation | jq --raw-output .key.document
```

**Publish it again after each change of the key or of the endpoint.** The self-test finds an old copy.
