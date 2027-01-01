<p align="center">
  <img src="packages/backoffice-host/plugin/branding/logo-surface.svg" alt="crombolo" width="420">
</p>

# Crombolo

Crombolo is a content management system. Editors get the back office Umbraco editors
know: the content tree, drafts and publishing, version history, media, forms, members,
users and permissions. Underneath, it runs on open-source databases (SQLite, or Postgres
when a site grows) and a Bun and TypeScript-based modern web platform, and comes with a fully-functional CLI out of the box for agent-assisted development.

Crombolo is in active development. What is built and what is planned are tracked as
[stories](docs/stories/README.md).

## How it works

1. **Main is the live site. The only way to change it is to publish a workspace.**
2. **A workspace is the site with a set of edits on top:** to pages, media, types, templates or code. Only those edits are held back.
3. **Publishing applies all of a workspace's edits together, or none of them.**
4. **If Main has changed the same thing since, you resolve that first.**
5. **Once published, it's a change.** It's listed, and can be reverted as a whole.
6. **Settings, such as users, languages and hostnames, are set directly and apply at once.** They're in no workspace and no change, and they stay on this site.

## Getting started

This walks you from nothing to Harbourstone, a sample site for a coastal distillery,
running on your own computer. It takes about five minutes. You need a Mac or a Linux
computer; on Windows, run these steps inside WSL, Windows' own Linux.

**1. Install Bun,** which Crombolo runs on. Open a terminal and run:

```bash
curl -fsSL https://bun.sh/install | bash
```

Then close the terminal and open a new one, so it finds Bun.

**2. Install the Crombolo command line:**

```bash
bun add -g @crombolo/cli
```

`crombolo --version` now says which version you have.

**3. Make a folder for the site, and go into it:**

```bash
mkdir harbourstone
cd harbourstone
```

**4. Create the site from the Harbourstone template:**

```bash
crombolo init --name "Harbourstone" --template demo/harbourstone
```

**5. Install what the site needs:**

```bash
crombolo install
```

**6. Start it:**

```bash
crombolo start
```

The first start adds the template's pages and pictures. When it is ready, it prints two
addresses and a username and password:

- **The site:** open <http://localhost:8080/> in your browser.
- **The back office,** where you edit it: open <http://localhost:8080/crombolo> and sign
  in with the username and password it printed.

Press **Ctrl-C** in the terminal to stop the site, and run step 6 again to start it.
A new password is printed each time.

**Other templates.** `crombolo init --template list` shows them all. In a new, empty
folder, use any of them in step 4 in place of `demo/harbourstone`, or leave out
`--template` for an empty site.

## Developing Crombolo

To change Crombolo itself, read how it works, or build sites of your own, see
[docs/development.md](docs/development.md): setting up, running from source, the tests,
the structure of the repository and every design document.

## Security

Found a security flaw? Report it privately: [SECURITY.md](SECURITY.md) says how.

## Licence

Crombolo is under the Apache License 2.0; see `LICENSE` and `NOTICE`. It is an
independent project, not affiliated with, endorsed by or sponsored by Umbraco A/S, which
owns the Umbraco trademark.
