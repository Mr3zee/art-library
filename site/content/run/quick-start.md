---
title: Quick start
description: After this page, a library runs on this computer, and you are its first reader.
---

You need Docker and `git`. The first start downloads and builds everything. This takes most of the ten minutes. Each later start takes some seconds.

## 1. Get the files

```sh
git clone {{repository}}.git art-library
cd art-library/deploy
```

Run all further commands in the directory `deploy`.

## 2. Start it

```sh
docker compose up --build --detach --wait
```

The command ends when all services are ready. This check then answers `{"status":"ready"}`:

```sh
curl http://localhost:8480/api/v1/ready
```

## 3. Create the first account

Open `http://localhost:8480` in a browser on the same computer. The front desk shows the first card of the library.

1. Write a user name, your name, and a password with at least 10 characters.
2. Press Enter.

**The first account is the administrator.** So create it before anybody else can reach the instance. All other readers need an invite, see [Accounts](accounts.md).

That's it. [Your first visit](../use/first-visit.md) and [Add books](../use/add-books.md) show what to do in the room.

## Stop and start

| Task | Command |
|---|---|
| Stop it and keep the data | `docker compose down` |
| Start it again | `docker compose up --detach --wait` |
| See what runs | `docker compose ps` |
| Read the logs | `docker compose logs gateway` |

> [!WARNING]
> `docker compose down --volumes` deletes all accounts, books, and covers.

## If port 8480 is in use

Settings are in a file with the name `.env` in the directory `deploy`. Copy the example first:

```sh
cp .env.example .env
chmod 600 .env
```

Then change the port and the address in `.env`. The links that the instance makes start with this address:

```ini
GATEWAY_PORT=8490
GATEWAY_PUBLIC_URL=http://localhost:8490
```

The database also has a port on this computer. If 15432 is in use, change `POSTGRES_PORT`. Start the instance again with the command of step 2.

## What this setup is

- Only this computer can reach the instance. Docker opens the ports on `127.0.0.1` only.
- The database has simple default passwords. That is fine while nothing else can reach it. For a [home network](home.md) or a [server](server.md), set your own.
- There is no contact with other instances.

## Next

Make a [backup](backup.md) before you write your first long review.
