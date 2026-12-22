---
title: Run on Postgres
summary: Move the site from SQLite onto a Postgres database, in its own folder, its pages and people and all.
order: 13
start: your-first-site
way: command-line
---

You will start a Postgres database and move the site onto it where it is: the same folder, and the same git repository.

## Move it

### Stop the site

Press Ctrl+C in the terminal running the site, so nothing changes it while it moves.

> You'll see the site stop, and the prompt return.

### Start a Postgres database

Start Postgres in Docker, or use your own server with an empty database made for the site.

```sh
docker run -d --name riverside-db -p 5432:5432 \
  -e POSTGRES_USER=crombolo -e POSTGRES_PASSWORD=crombolo \
  -e POSTGRES_DB=riverside-bakery postgres:18-alpine
```

> You'll see a long id, as Docker starts the database in the background.

### Move the site onto it

Copy everything onto the new database: pages, media, history, users and members. `--yes` goes ahead without asking; `--dry-run` instead says what it would copy.

```sh
bunx crombolo database move --to postgres \
  --url postgres://crombolo:crombolo@localhost:5432/riverside-bakery --yes
```

> You'll see `every count matches`, then `Set CROMBOLO_DB and CROMBOLO_POSTGRES_URL in .env.` The SQLite file stays, renamed `crombolo.sqlite.moved`, until you remove it.

### Start it

Start the site, now on Postgres.

```sh
bun start
```

> You'll see `Crombolo is running`, with `database postgres` below the addresses, and a new password under `Sign in with`. The home page is just as it was, and everyone who could sign in still can.

### Where next

To go back to SQLite, rename `crombolo.sqlite.moved` to `crombolo.sqlite` and take the two lines out of `.env`. [Configuration](/docs/guides/configuration/) covers the database settings, and [Operations](/docs/guides/operations/) how backups work on Postgres.
