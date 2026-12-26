# 894 — Host names, "Used by" and suggestions keep to what someone may open

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 863, 890

## Story

As an administrator who limits people to part of the site, I want every command and list to keep to it, so that the limit means what it says.

## Context

Found by reading while building `863`, 2026-12-26; none is reproduced yet. The maintainer asked for every bug found to be fixed in 0.116.0.

1. `crombolo domains set` and `clear` take any page, whatever the person's start folders, and `domains list` names any page.
2. The back office's *Used by* names every item, those the person may not open among them. `863` counts them without a name for the commands.
3. `content inspect` with a wrong path suggests the names beside it, pages outside the start folders among them.
4. In the folder, `content find` and `content show` ask for the *Pages* section; with `--profile` they ask for *Content*. A group with one of the two is
   answered differently.

## Acceptance criteria

- [ ] A test shows each first, or the story says why it isn't one.
- [ ] `domains list`, `set` and `clear` keep to the pages the person may open, and to change one they need what the back office's *Culture and hostnames* needs, here
      and with `--profile`.
- [ ] *Used by* counts what the person may not open and doesn't name it, for pages, media and Library items, in Main and in a workspace; so does what is said before
      something in use is deleted.
- [ ] A wrong path suggests only names the person may open, in every command that suggests one.
- [ ] `content find` and `show` ask for the same section here as with `--profile`: the one the back office asks for.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes under *Security*.
