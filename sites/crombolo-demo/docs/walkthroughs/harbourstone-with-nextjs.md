---
title: Harbourstone with Next.js
summary: Harbourstone with a Next.js front end in web/, the front end and the back office both running.
order: 18
site: Harbourstone
feature: next-js-front-ends
choice: Database: SQLite, Postgres
way: command-line
---

In a few minutes you will have Harbourstone, the sample site for a coastal distillery, with its pages drawn by a Next.js app in `web/`. Crombolo keeps the content and the back office; the Next.js app reads the pages from it and shows them to visitors, with drafts in Draft Mode and its cache cleared when a page is published. Every step is a command you can copy and paste. The site keeps its content in SQLite, which needs nothing installed beyond [Bun](https://bun.sh), or in Postgres if you'd rather: pick one at the start.

## Before you start

### Check your system

Crombolo runs on macOS and Linux, and on Windows through WSL 2, so on Windows open a WSL terminal and run every step there.

```sh
uname -s
```

> You'll see `Darwin` on a Mac, or `Linux` on Linux and in WSL.

> **On Windows without WSL?** Run `wsl --install` in PowerShell as an administrator, restart, then open the Ubuntu terminal it adds.

### Check Bun

Check that Bun 1.3 or later is installed, as it runs the site, its command line and the Next.js app.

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

Create a folder and set up Harbourstone in it with its Next.js app, its content kept in a file beside it.

```sh
mkdir harbourstone && cd harbourstone
bunx @crombolo/cli@latest init --name "Harbourstone" --template demo/harbourstone-next
```

> You'll see `A site called "Harbourstone", on SQLite, from the template "demo/harbourstone-next", with a Next.js front end in web/.`, then the commands to run next.

### Make the site [Postgres]

Create a folder and set up Harbourstone in it with its Next.js app, its content kept in Postgres.

```sh
mkdir harbourstone && cd harbourstone
bunx @crombolo/cli@latest init --name "Harbourstone" --template demo/harbourstone-next --postgres
```

> You'll see `A site called "Harbourstone", on Postgres, from the template "demo/harbourstone-next", with a Next.js front end in web/.`, then the commands to run next. The database's address is in `.env`; change `CROMBOLO_POSTGRES_URL` there if yours is somewhere else.

### Install it

Install the packages of the site and of its Next.js app, in `web/`.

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

### Start both

Start the site and the Next.js app together. The first start adds the template's pages and pictures, and publishes them.

```sh
bun run dev
```

> You'll see `Crombolo is running`, with a username and password under `Sign in with`, then Next.js's `Ready in` for the app, on `http://localhost:3000`. Ctrl+C stops both.

> **Make a note of the username and password now.** The password is made up fresh each time the site starts, and it isn't shown anywhere else.

### Welcome to Harbourstone

Harbourstone is up and running, its pages drawn by Next.js.

- **Your site:** <http://localhost:3000/> is the Next.js app in `web/`, showing the distillery's pages, its shop and a comparison of the bottlings.
- **The back office:** <http://localhost:8080/crombolo> is where you write and publish content. Publish a change and the app shows it; Preview opens a draft in the app's Draft Mode.
- **Signing in:** open the back office and enter the username and password you noted. If you lost them, stop with Ctrl+C and run `bun run dev` again for a new password.
- **Next:** the app's pages are in `web/app`, and the views it draws them with in `web/components`. [Templates](/docs/getting-started/templates/) lists the other ways to start a site.
