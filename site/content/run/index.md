---
title: Run an instance
short: Start here
description: After this page, you know what an instance needs and which guide to follow.
---

An instance is your own copy of Art Library. It runs in Docker on one computer: a PC, a small home server, or a rented server. One instance can have accounts for a family or a group of friends. You are its administrator.

> [!WARNING]
> This is an early version. There is no release, no version number that you can rely on, and no tested way from an old version to a new one. **Your data can be lost in an update.** Make a [backup](backup.md) before each one. Don't open an instance to the internet yet: a second security review and a trial are still open.

## Choose your way

| You want to | Read |
|---|---|
| Try it on this computer | [Quick start](quick-start.md), ten minutes |
| Use it from each device at home | Quick start, and then [At home, for all your devices](home.md) |
| Prepare a server with a domain of your own | Quick start for a first look, and then [On a server](server.md) |

## What you need

| Part | Requirement |
|---|---|
| Computer | 4 GB of free memory for the default setup with a container for each service, or 2.5 GB for [one container](server.md#one-container-for-a-small-server). About 10 GB of free disk space for the images and their build. |
| Software | Docker Engine 28 or later with Docker Compose 2.24.4 or later, and `git`. On a Mac or on Windows, use Docker Desktop. |
| For the terminal steps | `curl` 7.82 or later, `jq`, and `openssl` |
| Domain | Only for contact with other instances, and for a certificate that all devices trust |
| Internet | The build downloads its parts. Later, the instance asks Open Library when somebody looks for a book. |

You don't need an account with the project. The instance never calls the project, not even to look for updates.

## What runs in it

| Service | What it does | Port inside Docker |
|---|---|---|
| `gateway` | Serves the web app and its API. It is the only service that a browser talks to. | 8480 |
| `library` | Accounts, shelves, books, and reviews | 8482 |
| `catalog` | Looks for books in the outside catalogs, and keeps the covers | 8481 |
| `federation` | The contact with other instances. It is off until you turn it on. | 8483, and 8484 for other instances |
| `sync` | Keeps the imports from other book services. The web app has no page for an import yet. | 8485 |
| `postgres` | The databases | 5432 |

`library`, `catalog`, `federation`, and `sync` trust each caller. So their ports are never open outside of Docker, and they must stay closed.
