---
title: Uninstall
description: After this page, nothing of the instance is left on the computer.
---

Do you want to keep the books? Make a [backup](backup.md) first, and copy it to another computer.

## 1. End the contact with other instances

Skip this step if the instance has no domain. Otherwise, turn the contact off as in [On a server](server.md#7-turn-on-the-contact), with `OFF` as the mode. The instances of your friends then see that yours isn't available.

## 2. Remove the containers and the data

In the directory `deploy`:

```sh
docker compose --profile all-in-one --profile observability down --volumes --rmi local
```

> [!WARNING]
> This deletes all accounts, books, covers, and the key of the instance. Nobody can undo it.

The command removes the containers, the networks, the volumes, and the images that it built. It works also when you never used the two profiles.

These commands must show nothing more:

```sh
docker ps --all --quiet --filter label=com.docker.compose.project=art-library
docker volume ls --quiet --filter label=com.docker.compose.project=art-library
```

## 3. Remove the rest

- The images that Docker downloaded, for example `postgres:18-alpine` and `caddy:2.11-alpine`. Remove them only if no other program uses them: `docker image rm postgres:18-alpine`.
- The directory `art-library`, with your settings in `deploy/.env`.
- Your backups. They have the data of all readers.
- The port forward in the router, the records in DNS, and the certificate on your devices, if you made them.
