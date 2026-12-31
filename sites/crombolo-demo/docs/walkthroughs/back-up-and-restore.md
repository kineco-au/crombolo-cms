---
title: Back up and restore
summary: Take a backup of the site, change it, then bring the backup back.
order: 14
start: your-first-site
way: command-line
---

You will back up the whole site, change the home page, restore the backup and see the change gone, then undo the restore. A backup holds the database, with its pages, users, members and settings, and the site's files and media.

## Take a backup

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Back up the site

Write the whole site into one file, with a note saying what it is for.

```sh
bunx crombolo backup --note "before the holidays"
```

> You'll see `wrote backups/`, then the file's name. It is in `backups/`, which git ignores: it holds your users' passwords, scrambled, so keep any copy of it somewhere only you can read.

## Change something

### Change the home page

Give the home page a new title, and publish it.

```sh
bunx crombolo content update /Home --set "title=Closed for the holidays" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `saved /Home`, then `published`.

### See the change

Start the site, and look at the home page.

```sh
bun start
```

> You'll see `Crombolo is running`, and the home page now says Closed for the holidays.

## Bring it back

### Stop the site again

Press Ctrl+C in the terminal running the site: a restore waits until nothing serves the site.

> You'll see the site stop, and the prompt return.

### See the backups

List the site's backups, newest first.

```sh
bunx crombolo backup list
```

> You'll see one, ending `before the holidays`.

### Restore the backup

Put the newest backup back. It asks before replacing the site, and `--yes` answers.

```sh
bunx crombolo restore --last --yes
```

> You'll see `Restoring`, then `Restored`. Before it changed anything it backed up the site as it was, named under `backup`. Users, members and settings are back as they were too.

### See it back

Start the site again.

```sh
bun start
```

> You'll see `Crombolo is running`, and the home page says Home again.

## Undo the restore

### Stop the site once more

Press Ctrl+C in the terminal running the site.

> You'll see the site stop, and the prompt return.

### Put the change back

Restore the newest backup again, which is now the one the restore took of the site as it was.

```sh
bunx crombolo restore --last --yes
```

> You'll see `before restore`, then `Restored`.

### See the change again

Start the site.

```sh
bun start
```

> You'll see `Crombolo is running`, and the home page says Closed for the holidays again.

### Where next

[Operations](/docs/guides/operations/) covers where backups are kept and how many, and backing up a site on Postgres.
