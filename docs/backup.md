# Backup, restore, and upgrade

This draft guide is for the administrator of a self-hosted instance. All commands run in the root of the repository.

An instance has three parts. A backup needs all of them, from the same moment:

| Part | Place | Without it |
|---|---|---|
| The databases `catalog`, `library`, and `federation` | The volume `postgres-data` | The accounts, the books, and the friendships are lost. |
| The cover files | The volume `catalog-covers` | The books have no covers. |
| The instance key: `instance.key`, and also `instance.key.next` while a rotation waits | The volume `federation-key` | Each friend on another instance must confirm a new key. |

An instance without `FEDERATION_DOMAIN` has no key.

**Keep a backup secret.** Everybody with the key files can act as your instance. The databases have the hashes of the passwords.

## Make a backup

```sh
deploy/backup.sh /srv/backup/2026-12-24
```

- The directory must be new.
- The script stops the services, saves all parts, and starts the services again.
- For an instance in one container, add `all-in-one` as the second argument.
- For another Compose project than `art-library`, set `COMPOSE_PROJECT_NAME`.

Then confirm the backup in the settings of the administrator. Until this confirmation, the settings show that the current key has no backup.

Make a new backup after each of these events:

- The first start with a domain.
- A rotation of the key. The other instances never accept the old key again, so an older backup loses the identity.
- `new-identity` or `accept-key`.

To save only the key, use the command `backup-keys`. The service can run. The command fails when a file lacks a key that the database expects:

```sh
mkdir -p /srv/backup/key-2026-12-24
docker compose -f deploy/compose.yaml run --rm --no-deps --user root \
  --volume /srv/backup/key-2026-12-24:/backup federation backup-keys /backup
```

## Restore a backup

Restore only to an instance without data. On a new server:

1. Copy the repository in the version of the backup or a newer one, `deploy/.env`, and the backup.
2. Run `docker compose -f deploy/compose.yaml build`.
3. Run `deploy/restore.sh /srv/backup/2026-12-24`. It stops when a database or the key volume has data already.
4. Start the services: `docker compose -f deploy/compose.yaml up --detach --wait`.

For an instance in one container, add `all-in-one` to the three commands.

### After a restore

A restore brings back the old state on your side only. Check these points:

- **Friends:** a friendship that ended after the backup is there again. The other side doesn't have it, so a visit shows that the friend
  isn't available. Remove the friend again. A block that a user made after the backup is lost.
- **Invites:** an invite link that somebody used after the backup works again until it expires.
- **Accounts:** a changed password is the old one again, and an ended session is valid again until it expires.
- **Key:** look at the known instances in the settings. When all of them show "no valid signature", the backup can be from before a
  rotation. See the last row of the next table.

### When the parts don't match

When the key and the database don't match, `federation` doesn't start. Its log names the expected key and the repair:

```sh
docker compose -f deploy/compose.yaml logs federation
```

The own library works without `federation`.

| Database | Key files | What happens | Repair |
|---|---|---|---|
| Any | Missing or not valid | `federation` doesn't start. | Restore the files from a backup. Without one, use `new-identity`. |
| After a rotation | From before it | `federation` doesn't start. | Restore newer files. Without them, use `new-identity`. |
| Before a rotation | From after it | `federation` doesn't start. | `accept-key` |
| Before a rotation | From the middle of it | `federation` starts with the old key and writes a warning. | `accept-key` when the rotation ended. Otherwise nothing. |
| In the middle of a rotation | From the middle of it | `federation` starts, and the rotation continues. | None |
| In the middle of a rotation | Only one of the two files | `federation` doesn't start. | Restore the missing file. When only the old key is lost, `accept-key` works too. When only the new key is lost, the last way is `new-identity`. |
| Without a key | With a key | `federation` doesn't start. | Restore the database that belongs to the key. Without it, use `accept-key`. |
| Before a rotation | From before it, and the rotation ended later | `federation` starts, but the friends on other instances reject the old key. | `new-identity` |

## Repair the key

Two commands change the key. Both need a stopped service, and both have the domain as an argument:

```sh
docker compose -f deploy/compose.yaml stop federation
docker compose -f deploy/compose.yaml run --rm --no-deps federation accept-key books.example.org
docker compose -f deploy/compose.yaml run --rm --no-deps federation new-identity books.example.org
docker compose -f deploy/compose.yaml up --detach federation
```

For an instance in one container, write `all-in-one` in place of `federation`. The commands are the same.

| Exit code | Meaning |
|---|---|
| 0 | The command is complete, or the database already has the key. |
| 1 | The command failed. The output has the reason. |
| 2 | Nothing changed. The confirmation or an argument is missing. |

A command never deletes a key that it replaces. It copies the file to `instance.key.replaced-1` in the same directory and prints the name.
Delete the copy when you don't need it.

### `accept-key`: the database is older than the key file

The command stores the public key of the file in the database. It continues without a question when it finds a proof:

1. The database has the key as the next key of a rotation.
2. The document at `https://<domain>/.well-known/art-library` has the key. While the service is stopped, only a static web server has this
   document.

Otherwise it prints the ID of the key and stops. Make sure that this instance used the key before, and run the command
that it prints:

```sh
docker compose -f deploy/compose.yaml run --rm --no-deps federation accept-key books.example.org --confirm <ID>
```

- Friends who know this key notice nothing.
- After a confirmation without a proof, a friend whose instance missed the rotation must confirm the key.

### `new-identity`: the key is lost

**Use this command only when no backup has a key that the friends accept.** After a theft of the key, start a rotation in the settings
instead. The friends then notice nothing, and their instances reject the stolen key after at most 24 hours.

The command can't be undone after a friend confirmed the new key.

The first call changes nothing. It prints what happens and the command with `--confirm` and the ID of the current key.

After the second call and the start of the service:

1. Your instance calls each instance with a friend. These instances see the new key without a proof.
2. They check your document again for 6 hours. In this time, no visit works.
3. Each friend sees that your library has a new lock, and confirms or ends the friendship. The decision is for one friend only.

Give your friends the new key ID in another way, for example by phone, so that they can compare it.

Friends on your own instance notice nothing. The invite links for other instances that you sent before are no longer valid.

When a static web server has your document, publish the new one from the settings.

## Upgrade an instance without friends

An instance of the first version has no database for `federation`.

1. Get the files of the new version, and don't build the images yet. Set `FEDERATION_DB_PASSWORD` in `deploy/.env`. Don't set
   `FEDERATION_DOMAIN`.
2. Create the missing database. The script changes no existing one:

   ```sh
   docker compose -f deploy/compose.yaml up --detach --wait postgres
   docker compose -f deploy/compose.yaml exec postgres sh /docker-entrypoint-initdb.d/init-databases.sh
   ```

3. Make a backup with `deploy/backup.sh`. It still uses the images of the old version.
4. Start the new version: `docker compose -f deploy/compose.yaml up --build --detach --wait`.

The accounts and the books stay as they are. Contact with other instances is off, and the instance has no key.

**To turn on the contact with other instances later,** set `FEDERATION_DOMAIN` and start the service again. This start creates the key. The
mode is then `open`. To select another mode before the first contact, also set `FEDERATION_MODE` to `off` or `allowlist`. Then make a backup.
The domain can't change later.
