---
title: Run on Postgres
summary: Move the site from SQLite onto a Postgres database, its pages and all.
order: 10
start: your-first-site
---

You will copy the whole site into one file, start a Postgres database, and bring the copy into a new site that keeps its content there.

## Copy it out

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Copy the site into a file

Write the whole site into one file: its types, views, every page, and its media files.

```sh
bunx crombolo site export --out ../bakery.tgz --with-media
```

> You'll see `wrote ../bakery.tgz`, then `content 1 document`. Users and members aren't in it: they move on their own.

## Move it

### Start a Postgres database

Start Postgres in Docker, or use your own server with a database made for the site.

```sh
docker run -d --name riverside-db -p 5432:5432 \
  -e POSTGRES_USER=crombolo -e POSTGRES_PASSWORD=crombolo \
  -e POSTGRES_DB=riverside-bakery postgres:18-alpine
```

> You'll see a long id, as Docker starts the database in the background.

### Make the new site

Make a folder beside the old one, and set up a site in it that keeps its content in Postgres.

```sh
mkdir ../riverside-postgres && cd ../riverside-postgres
bunx @crombolo/cli@latest init --name "Riverside Bakery" --postgres --empty
bun install
```

> You'll see `A site called "Riverside Bakery", on Postgres.` The database's address is in `.env`; change `CROMBOLO_POSTGRES_URL` there if yours is somewhere else.

### Bring the content across

Fill the new site from the file. Its database is still empty, so there is nothing to back up first, which `--backup-taken` says.

```sh
bunx crombolo site import ../bakery.tgz --replace --backup-taken
```

> You'll see `1 created`, then `published 1 page(s)`.

### Start it

Start the site from its new home.

```sh
bun start
```

> You'll see `Crombolo is running`, with `database postgres` below the addresses, and a new username and password under `Sign in with`. The home page is just as it was. The old folder still holds the SQLite site, untouched, until you remove it.

### Where next

[Configuration](/docs/guides/configuration/) covers the database settings, and [Operations](/docs/guides/operations/) how backups work on Postgres.
