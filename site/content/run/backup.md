---
title: Backup and restore
description: After this page, you can save your instance and bring it back.
---

All commands run in the directory `deploy`. **Don't add the option `-f`**, see [On a server](server.md).

## What a backup needs

| Part | Without it |
|---|---|
| The databases | All accounts, books, reviews, and notes are lost. |
| The covers | The books have no pictures. |
| The key of the instance | Each friend on another instance must confirm a new key. An instance without `FEDERATION_DOMAIN` has no key. |
| Your settings: `deploy/.env`, and the files that you added | You must write them again. |

The script `backup.sh` saves the first three at one moment. **Save `.env` yourself.**

## Make a backup

```sh
./backup.sh /srv/backup/2026-12-24
```

- The directory must be new, and its path must not have a colon.
- The services stop for this time, usually less than a minute, and then they start again.
- The last line says if the backup is complete. **Never keep one that isn't.**
- For [one container](server.md#one-container-for-a-small-server), add `all-in-one` at the end.

The directory then has `library.dump`, `catalog.dump`, `federation.dump`, `sync.dump`, `covers.tar`, and the directory `keys` if the instance has a key.

> [!WARNING]
> Keep a backup secret. It has the private notes of all readers as readable text. With the key files, a person can act as your instance.

Copy the backup to another computer. A backup on the same disk doesn't help when the disk breaks.

## When to make one

- Before each update.
- Regularly, for example each night. Give each backup a new directory with the date.
- After the first start with a domain, and after each change of the key.

## Restore a backup

Restore only to an instance without data. On a new computer:

1. Get the files of the repository, in the version of the backup or a newer one. Copy your `.env` and your own files into `deploy`.
2. Build the images:

   ```sh
   docker compose build
   ```

3. Restore. The script checks all files before it writes something:

   ```sh
   ./restore.sh /srv/backup/2026-12-24
   ```

4. Start the services:

   ```sh
   docker compose up --detach --wait
   ```

For one container, use these three commands. On a server, add `proxy` to the last one:

```sh
docker compose build all-in-one
./restore.sh /srv/backup/2026-12-24 all-in-one
docker compose up --detach --wait all-in-one
```

**Keep the old computer off.** Two instances with one key and one domain confuse all friends.

## Restore on the same computer

First delete the data that is there. Make sure that you have a complete backup:

```sh
docker compose --profile all-in-one down --volumes
```

> [!WARNING]
> This deletes the databases, the covers, the key, and on a server also the certificate of the proxy.

Then start with step 3 above. Do the same when a restore stopped in the middle.

## After a restore

Everything is as it was at the time of the backup. So look at these points:

- **Accounts:** an account that you deleted or turned off later is there again. A password that somebody changed later is the old one.
- **Invites:** a code for a new account that somebody used after the backup works again until it expires.
- **Friends:** a friendship that ended later is there again on your side. Links for a new friend and for a new password are gone.

## The key of the instance

An instance with a domain has a private key. It signs each call, and the instances of your friends remember it. When somebody else answers under your domain without this key, your friends notice it.

- **Lost key, but a backup exists:** restore the files. Your friends notice nothing.
- **Lost key, and no backup:** you need a new identity. Then each friend sees a warning and must confirm the new key. Tell them the new key in another way, for example on the phone.

If `federation` doesn't start after a restore, the key and the database don't belong together. The log names the command that repairs it:

```sh
docker compose logs federation
```

Your own library works in the meantime. Stop the service, run the command of the log, and start the service again. For example, with your own domain:

```sh
docker compose stop federation
docker compose run --rm --no-deps federation accept-key library.example
docker compose up --detach --wait federation
```

| Command | Use it when |
|---|---|
| `accept-key library.example` | The key is newer than the database. |
| `new-identity library.example` | No backup has the key. **You can't undo it.** |

When something has to change, the command first explains it. It changes nothing until you run it again with your confirmation.

To save only the key while the instance runs:

```sh
mkdir -p /srv/backup/key-2026-12-24
docker compose run --rm --no-deps --user root \
  --volume /srv/backup/key-2026-12-24:/backup federation backup-keys /backup
```
