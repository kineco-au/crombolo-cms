---
title: Harbourstone
summary: From an empty folder to Harbourstone, a sample site for a coastal distillery with a shop, running and signed in to the back office.
order: 17
site: Harbourstone
choice: Database: SQLite, Postgres
way: command-line
---

In a few minutes you will go from an empty folder to Harbourstone running on your own computer: a sample site for a coastal distillery, with its range of whisky, a contact form, and a shop that sells from a sample catalogue, so no store is needed yet. Every step is a command you can copy and paste. The site keeps its content in SQLite, which needs nothing installed beyond [Bun](https://bun.sh), or in Postgres if you'd rather: pick one at the start.

The walkthroughs that build on Harbourstone start from this site.

## Before you start

### Check your system

Crombolo runs on macOS and Linux, and on Windows through WSL 2, so on Windows open a WSL terminal and run every step there.

```sh
uname -s
```

> You'll see `Darwin` on a Mac, or `Linux` on Linux and in WSL.

> **On Windows without WSL?** Run `wsl --install` in PowerShell as an administrator, restart, then open the Ubuntu terminal it adds.

### Check Bun

Check that Bun 1.3 or later is installed, as it runs the site and its command line.

```sh
bun --version
```

> You'll see a version such as `1.3.4`.

> **Not found, or older than 1.3?** Install it with `curl -fsSL https://bun.sh/install | bash`, or update it with `bun upgrade`, then open a new terminal.

### Check Docker [Postgres]

Check that Docker is running, to start the database in, unless you have a Postgres server of your own.

```sh
docker info --format '{{.ServerVersion}}'
```

> You'll see Docker's version. An error saying it can't connect means Docker isn't running: start Docker Desktop, or the Docker service, and try again.

## Up and running

### Start a Postgres database [Postgres]

Start Postgres in Docker, or use your own server with a database made for the site.

```sh
docker run -d --name harbourstone-db -p 5432:5432 \
  -e POSTGRES_USER=crombolo -e POSTGRES_PASSWORD=crombolo \
  -e POSTGRES_DB=harbourstone postgres:18-alpine
```

> You'll see a long id, as Docker starts the database in the background.

### Make the site [SQLite]

Create a folder and set up Harbourstone in it, from its template, its content kept in a file beside it.

```sh
mkdir harbourstone && cd harbourstone
bunx @crombolo/cli@latest init --name "Harbourstone" --template demo/harbourstone
```

> You'll see `A site called "Harbourstone", on SQLite, from the template "demo/harbourstone".`, then the commands to run next.

### Make the site [Postgres]

Create a folder and set up Harbourstone in it, from its template, its content kept in Postgres.

```sh
mkdir harbourstone && cd harbourstone
bunx @crombolo/cli@latest init --name "Harbourstone" --template demo/harbourstone --postgres
```

> You'll see `A site called "Harbourstone", on Postgres, from the template "demo/harbourstone".`, then the commands to run next. The database's address is in `.env`; change `CROMBOLO_POSTGRES_URL` there if yours is somewhere else.

### Install it

Install the site's packages.

```sh
bun install
```

> You'll see Bun install the packages. From here on, `bunx crombolo` runs your site's own command line.

### Install its extension

Install the extension the site runs for its redirects, which keeps its packages in a folder of its own.

```sh
bunx crombolo install
```

> You'll see `with @crombolo/simple-redirects; it builds.`

### Start it

Start the site. The first start adds the template's pages and pictures, and publishes them.

```sh
bun start
```

> You'll see `Crombolo is running`, with the addresses of the back office and the site, a username and password under `Sign in with`, and `Database created and seeded.`

> **Make a note of the username and password now.** The password is made up fresh each time the site starts, and it isn't shown anywhere else.

### Welcome to Harbourstone

Harbourstone is up and running, with its pages, its pictures and its shop.

- **Your site:** <http://localhost:8080/> shows the distillery's home page, with its range under Bottlings.
- **The shop:** <http://localhost:8080/shop> sells the bottlings, a tasting set and a glass. It sells from `catalogue.ts`, a sample catalogue, so you can fill a cart without a store of your own.
- **The back office:** <http://localhost:8080/crombolo> is where you write and publish content.
- **Signing in:** open the back office and enter the username and password you noted. If you lost them, stop the site with Ctrl+C and run `bun start` again for a new password.
- **Next:** pick a [walkthrough](/docs/walkthroughs/) that builds on Harbourstone, such as [Connect Shopify](/docs/walkthroughs/connect-shopify/), to sell from a store of your own.
