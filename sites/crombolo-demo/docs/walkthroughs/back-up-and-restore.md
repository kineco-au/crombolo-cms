---
title: Back up and restore
summary: Take a copy of the site, change it, then bring the copy back.
order: 11
start: your-first-site
choice: Database: SQLite, Postgres
---

You will copy the whole site into one file, change the home page, then restore the copy and see the change gone. The copy holds the site's types, views, pages and media; users, members and settings stay behind.

## Take a copy

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Copy the site into a file

Write the whole site into one file, with its media files and any pages not yet published.

```sh
bunx crombolo site export --out ../riverside-backup.tgz --with-media --drafts
```

> You'll see `wrote ../riverside-backup.tgz`, then `content 1 document`. Keep the file somewhere safe: it is readable by anyone who has it.

## Change something

### Change the home page

Give the home page a new title, and publish it.

```sh
bunx crombolo content update /Home --set "title=Closed for the holidays" --publish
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

Press Ctrl+C in the terminal running the site.

> You'll see the site stop, and the prompt return.

### Restore the copy [SQLite]

Put the site back as the file has it.

```sh
bunx crombolo site import ../riverside-backup.tgz --replace
```

> You'll see `1 changed`, then `published 1 page(s)`. Before it changed anything it saved the database beside it, named under `backup`. Pages made since the copy go to the recycle bin.

### Restore the copy [Postgres]

Put the site back as the file has it. The file is the backup here, which `--backup-taken` says.

```sh
bunx crombolo site import ../riverside-backup.tgz --replace --backup-taken
```

> You'll see `1 changed`, then `published 1 page(s)`. Pages made since the copy go to the recycle bin.

### See it back

Start the site again.

```sh
bun start
```

> You'll see `Crombolo is running`, and the home page says Home again.

### Where next

[Operations](/docs/guides/operations/) covers backing up the database itself, which keeps users and settings too.
