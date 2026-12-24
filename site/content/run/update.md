---
title: Update an instance
short: Update
description: After this page, you can bring in a new version with a way back.
---

> [!WARNING]
> There is no release yet, and no tested way from one version to the next. An update can refuse to start, or lose data. Update only when you have a backup and an hour of time.

Your instance never looks for new versions. Look at the [list of changes]({{repository}}/commits/main) from time to time.

## Before the update

1. Read what changed since your version.
2. Write down your version, so that you can come back to it:

   ```sh
   git log -1 --format=%H
   ```

3. Make a [backup](backup.md), and check that its last line says "complete".

## Update

In the directory `deploy`:

```sh
git pull
docker compose up --build --detach --wait
```

For one container on a server, name it: `docker compose up --build --detach --wait all-in-one proxy`.

Then open the library and look at some books.

## Go back

If the new version doesn't work, bring back the old files and the old data. Replace `OLD-VERSION` with the text that you wrote down:

```sh
docker compose --profile all-in-one down --volumes
git checkout OLD-VERSION
docker compose build
./restore.sh /srv/backup/2026-12-24
docker compose up --detach --wait
```

The first command deletes the current data. For one container, add `all-in-one` as in [Restore a backup](backup.md#restore-a-backup). An old version can't read the data of a newer one, so go back only with the backup.

To follow the new versions again later, run `git checkout main`.

## Clean up

Each update leaves old images behind. This command shows the space that Docker uses:

```sh
docker system df
```
