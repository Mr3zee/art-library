# Backup, restore, and upgrade

This draft guide is for the administrator of a self-hosted instance. All commands run in the directory `deploy`.

**Don't add the option `-f` to a command.** Without it, Compose uses the files of `COMPOSE_FILE` in `.env`. On [a server](run-an-instance.md), a command
with `-f compose.yaml` disconnects `federation` from the proxy, publishes the port of Postgres on the server, and drops the start after a reboot.

An instance has three parts. A backup needs all of them, from the same moment:

| Part | Place | Without it |
|---|---|---|
| The databases `catalog`, `library`, and `federation` | The volume `postgres-data` | The accounts, the books with their reviews and private notes, the crossed-out lines and notes, the books in the crate, and the friendships are lost. |
| The cover files | The volume `catalog-covers` | The books have no covers. |
| The instance key: `instance.key`, and also `instance.key.next` while a rotation waits | The volume `federation-key` | Each friend on another instance must confirm a new key. |

An instance without `FEDERATION_DOMAIN` has no key.

The backup doesn't have your settings: `deploy/.env` and your changes of `deploy/compose.yaml`. Save them too. Without the same
`FEDERATION_DOMAIN`, a restored `federation` doesn't start.

**Keep a backup secret.** Everybody with the key files can act as your instance. The databases have the hashes of the passwords and the private notes of all accounts as readable text. This includes each crossed-out line that its reader didn't rub out.

## Make a backup

```sh
./backup.sh /srv/backup/2026-12-24
```

- The directory must be new, and its path must not have a colon.
- The script stops the services, saves all parts, and starts the services again. It starts them also after an error, after Ctrl+C, and after
  a closed SSH session.
- **The last line says if the backup is complete.** Never keep a backup that isn't. The line names the part that failed. When only the
  instance key failed, the databases and the covers in the directory are complete, and [the key needs a repair](#when-the-parts-dont-match).
- For an instance in one container, add `all-in-one` as the second argument.
- For another Compose project than `art-library`, set `COMPOSE_PROJECT_NAME`.
- For [a server with a reverse proxy](run-an-instance.md), the script works in the same way. The proxy runs on, and its certificate isn't in the
  backup, because the proxy can get a new one.

Then confirm the backup in the settings of the administrator. Until this confirmation, the settings show that the current key has no backup.

Make a new backup after each of these events:

- The first start with a domain.
- A rotation of the key. The other instances never accept the old key again, so an older backup loses the identity.
- `new-identity` or `accept-key`.

To save only the key, use the command `backup-keys`. The service can run, and the command never changes the database. It fails when a file lacks a key that the database expects:

```sh
mkdir -p /srv/backup/key-2026-12-24
docker compose run --rm --no-deps --user root \
  --volume /srv/backup/key-2026-12-24:/backup federation backup-keys /backup
```

## Restore a backup

Restore only to an instance without data. On a new server:

1. Copy the repository in the version of the backup or a newer one, `deploy/.env`, and the backup.
2. Run `docker compose build`.
3. Run `./restore.sh /srv/backup/2026-12-24`. It checks all files first. It stops when a database or the key volume has data already.
4. Start the services: `docker compose up --detach --wait`. On a server, this starts the proxy too.

For an instance in one container, add `all-in-one` to the three commands. On a server, also add `proxy` to the command of step 4.

**Keep the old server off.** Two servers with one key and one domain confuse all friends: a message arrives at only one of them.

**After a failed restore,** the new instance can have a part of the data, and the script doesn't run again. Repair the cause. Then empty the new
instance and start again with step 3:

```sh
docker compose --profile all-in-one down --volumes
```

This command deletes the databases, the covers, **and the instance key** of the project, and on a server also
the certificate and the ACME account of the proxy. Use it only for the new instance, and only while you have
the backup.

### After a restore

A restore brings back the old state on your side only. Check these points:

- **Friends:** a friendship that ended after the backup is there again. The other side doesn't have it, so a visit shows that the friend
  isn't available. Remove the friend again. A block that a user made after the backup is lost.
- **Invites:** the restore deletes all invite links for friends, because a user can have revoked one after the backup. The users make new links.
  An invite for a new account that somebody used after the backup works again until it expires.
- **Accounts:** a changed password is the old one again, and an ended session is valid again until it expires. The restore deletes all links
  for a new password.
- **Deleted accounts:** an account that you deleted after the backup is there again, with its library. Delete it again. An account that you
  turned off after the backup is on again. The app can't show you which ones, so write down these changes.
- **Key:** look at the known instances in the settings. When all of them show "no valid signature", the backup can be from before a
  rotation. See the last row of the next table. Don't start a rotation before you looked for a newer key file.
- **Clock:** did the server ever run with a clock far in the future? Then the friends know a number for your endpoint that a restored database
  can't pass. When you then change `FEDERATION_PUBLIC_ENDPOINT`, they stay with the old endpoint. Correct the clock and start a rotation of the
  key in the settings: a new key counts from the start.

### When the parts don't match

When the key and the database don't match, `federation` doesn't start. Its log names the expected key and the repair:

```sh
docker compose logs federation
```

The own library works without `federation`.

| Database | Key files | What happens | Repair |
|---|---|---|---|
| Any | Missing or not valid | `federation` doesn't start. | Restore the files from a backup. Without one, use `new-identity`. |
| After a rotation | From before it | `federation` doesn't start. | Restore newer files. Without them, use `new-identity`. |
| Before a rotation | From after it | `federation` doesn't start. | `accept-key` |
| Before a rotation | From the middle of it | `federation` starts with the old key and writes a warning. | `accept-key` when the rotation ended. Otherwise nothing. Decide before the next rotation. |
| In the middle of a rotation | From the middle of it | `federation` starts, and the rotation continues. | None |
| In the middle of a rotation | Only one of the two files | `federation` doesn't start. | Restore the missing file. When only the old key is lost, `accept-key` works too. When only the new key is lost, `cancel-rotation` keeps the old one. |
| Without a key | With a key | `federation` doesn't start. | Restore the database that belongs to the key. Without it, use `accept-key` with the ID of the key. |
| Before a rotation | From before it, and the rotation ended later | `federation` starts, but the friends on other instances reject the old key. | First look for a newer key file: on the old server, in its volume, or in a directory of `backup-keys`. Put it in place of `instance.key` and use `accept-key`. This keeps the identity. Only when no such file exists, use `new-identity`. |

The log also names a copy in the key volume that has the expected key.

### The second file has an unknown key

The log says that `instance.key.next` has a key that the database doesn't know. The database is then older than the file, or a rotation failed at
its start.

- When a rotation ended after the backup, the friends know this key. Use `accept-key`.
- Otherwise delete the file.

A new rotation doesn't delete the file. It moves it to `instance.key.next.replaced-1` and writes a warning. When the friends know the key in this
file, they reject the key of the new rotation. Then put the key back:

```sh
docker compose stop federation
docker compose run --rm --no-deps --entrypoint sh federation -c \
  'cd /data/federation && cp -p instance.key instance.key.unused && cp -p instance.key.next.replaced-1 instance.key'
docker compose run --rm --no-deps federation accept-key books.example.org
```

## Repair the key

Three commands change the key. They need a stopped service, and they have the domain as an argument:

```sh
docker compose stop federation
docker compose run --rm --no-deps federation accept-key books.example.org
docker compose run --rm --no-deps federation cancel-rotation books.example.org
docker compose run --rm --no-deps federation new-identity books.example.org
docker compose up --detach --wait federation
```

For an instance in one container, write `all-in-one` in place of `federation`. The commands are the same.

| Exit code | Meaning |
|---|---|
| 0 | The command is complete, or nothing was necessary. The service starts. |
| 1 | The command failed. The output has the reason. |
| 2 | Nothing changed. The confirmation or an argument is missing. |

A command never deletes a key that it replaces. It copies the file to `instance.key.replaced-1` in the same directory and prints the name.
Everybody with such a file has a private key of your instance, so delete the copies when you don't need them.

**A replaced key never comes back.** The database remembers each key that a rotation, `new-identity`, or `accept-key` replaced, and `accept-key`
refuses it.

### `accept-key`: the database is older than the key file

The command stores the public key of the file in the database. It continues without a question when the key of the database signed the way to
the key of the file. The command finds these signatures in one of two places:

1. The database has the key as the next key of a rotation.
2. The document at `https://<domain>/.well-known/art-library` has all keys from the one of the database to the one of the file. While the service
   is stopped, only a static web server has this document.

A document without this chain is no proof, because everybody who controls the web server can write it.

Otherwise the command prints the ID of the key and stops. **Make sure that this instance used the key before:** compare the ID with an old log, a
printed key ID, or a friend who sees it in the address book. Then run the command that it prints:

```sh
docker compose run --rm --no-deps federation accept-key books.example.org --confirm <ID>
```

- Friends who know this key notice nothing.
- For all other friends on other instances, the friendship pauses. Each of them sees a new lock and decides if they trust the key.
- The key that the database had before ends for good. After a wrong confirmation, only a backup of the database from before it helps.

### `cancel-rotation`: the next key is lost

A rotation waits, `instance.key` is there, and `instance.key.next` is lost. Then `federation` doesn't start. This command ends the rotation and
keeps the current key, so the friends notice nothing.

The first call prints the ID of the next key. The second call needs it with `--confirm`.

**Did a static web server have the document with the next key?** Then other instances can know this key already, and they reject the current one
for good. In this case, only `new-identity` helps. When this instance makes its document itself, no other instance saw the next key.

After the start, you can start a new rotation in the settings.

### `new-identity`: the key is lost

**Use this command only when no backup has a key that the friends accept.** After a theft of the key, start a rotation in the settings
instead. The friends then notice nothing, and their instances reject the stolen key after at most 24 hours.

The command can't be undone. The old key ends for good, also when you find its file later.

The first call changes nothing. It prints what happens and the command with `--confirm` and the ID of the current key.

After the second call and the start of the service:

1. Your instance calls each instance with a friend. These instances see the new key without a proof.
2. They check your document again for 6 hours. In this time, no visit works.
3. Each friend sees that your library has a new lock, and confirms or ends the friendship. The decision is for one friend only.

Give your friends the new key ID in another way, for example by phone, so that they can compare it.

Friends on your own instance notice nothing. The invite links for other instances that you sent before are no longer valid.

When a static web server has your document, publish the new one from the settings.

## Upgrade an instance without friends

An instance of the first version has no database, no image, and no key for `federation`, and no database and no image for `sync`.

1. Get the files of the new version, and don't build the images yet. Set `FEDERATION_DB_PASSWORD` and `SYNC_DB_PASSWORD` in
   `deploy/.env`. Don't set `FEDERATION_DOMAIN`.
2. Make a backup with `./backup.sh`. It uses the images of the old version. It says that the instance has no database for `federation` and
   for `sync`, which is correct. Continue only when the last line says that the backup is complete.
3. Create the missing databases. The script changes no existing data, and it can run again:

   ```sh
   docker compose up --detach --wait postgres
   docker compose exec postgres sh /docker-entrypoint-initdb.d/init-databases.sh
   ```

4. Start the new version: `docker compose up --build --detach --wait`.

The accounts and the books stay as they are. Contact with other instances is off, and the instance has no key.

## Turn on the contact with other instances

These steps are for a new instance and for one after the upgrade. **The domain alone turns nothing on.**

1. Set `FEDERATION_DOMAIN` and start the service again. The domain can't change later. This start creates the key. The mode is `off`: the instance
   has no public document, and it rejects each call of another instance.
2. Make a backup, and confirm it in the settings of the administrator.
3. Run the self-test in the settings. It works in the mode `off`. The check of the document then shows `MODE_OFF`: the host and its certificate
   work, and the content has no check yet.
4. Set the mode to `open` or `allowlist` in the settings.
5. Run the self-test again. Now it checks the document too.

From step 4 on, users of other instances can send friend requests to the accounts of your instance. The block list, the allowlist, and the switch
of each account limit this.

`FEDERATION_MODE` can select another mode for the first start with a domain, for example for an automatic setup. Later, the variable has no effect.
