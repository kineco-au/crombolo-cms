---
title: Your first site
summary: From an empty folder to a running Crombolo site in a few minutes, signed in to the back office.
order: 1
site: Riverside Bakery
choice: Database: SQLite, Postgres
way: command-line
---

In a few minutes you will go from an empty folder to a running Crombolo site: a home page served on your own computer, and a back office where you and your editors write and publish content. Every step is a command you can copy and paste. The site keeps its content in SQLite, which needs nothing installed beyond [Bun](https://bun.sh), or in Postgres if you'd rather: pick one at the start.

The other walkthroughs build on this site: a bakery called Riverside.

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
docker run -d --name riverside-db -p 5432:5432 \
  -e POSTGRES_USER=crombolo -e POSTGRES_PASSWORD=crombolo \
  -e POSTGRES_DB=riverside-bakery postgres:18-alpine
```

> You'll see a long id, as Docker starts the database in the background.

### Make the site [SQLite]

Create a folder and set up a new site in it with no pages yet (`--empty`), its content kept in a file beside it.

```sh
mkdir riverside-bakery && cd riverside-bakery
bunx @crombolo/cli@latest init --name "Riverside Bakery" --empty
```

> You'll see `A site called "Riverside Bakery", on SQLite.`, then the commands to run next.

### Make the site [Postgres]

Create a folder and set up a new site in it, with its content kept in Postgres.

```sh
mkdir riverside-bakery && cd riverside-bakery
bunx @crombolo/cli@latest init --name "Riverside Bakery" --postgres --empty
```

> You'll see `A site called "Riverside Bakery", on Postgres.`, then the commands to run next. The database's address is in `.env`; change `CROMBOLO_POSTGRES_URL` there if yours is somewhere else.

### Install it

Install the site's packages.

```sh
bun install
```

> You'll see Bun install the packages. From here on, `bunx crombolo` runs your site's own command line.

### Add a type of page

Say what a page holds: this one gets a title, and a view that shows it.

```sh
bunx crombolo types new content-type contentPage --name Page --at-root \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `added the content type "Page"` and `created components/content-types/contentPage.tsx`.

### Write the home page

Make the home page and publish it.

```sh
bunx crombolo content new /Home --type contentPage --set title=Home --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `made /Home (Page)`, then `published`.

### Start it

Start the site.

```sh
bun start
```

> You'll see `Crombolo is running`, with the addresses of the back office and the site, and a username and password under `Sign in with`.

> **Make a note of the username and password now.** The password is made up fresh each time the site starts, and it isn't shown anywhere else.

### Welcome to Crombolo

Congratulations! Welcome to your new Crombolo site: it's up and running, and ready for content.

- **Your site:** <http://localhost:8080/> shows the home page.
- **The back office:** <http://localhost:8080/crombolo> is where you write and publish content.
- **Signing in:** open the back office and enter the username and password you noted. If you lost them, stop the site with Ctrl+C and run `bun start` again for a new password.
- **Next:** pick a [walkthrough](/docs/walkthroughs/) to add to it. [Templates](/docs/getting-started/templates/) start a site with ready-made pages, and the [Guides](/docs/guides/) explain each part in depth.
