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

- [x] A test shows each first, or the story says why it isn't one.
- [x] `domains list`, `set` and `clear` keep to the pages the person may open, and to change one they need what the back office's *Culture and hostnames* needs, here
      and with `--profile`.
- [x] *Used by* counts what the person may not open and doesn't name it, for pages, media and Library items, in Main and in a workspace; so does what is said before
      something in use is deleted.
- [x] A wrong path suggests only names the person may open, in every command that suggests one.
- [x] `content find` and `show` ask for the same section here as with `--profile`: the one the back office asks for.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes under *Security*.

## Implementation

All four are faults: `tests/start-folders-named.test.ts` failed on each before the change.

**Host names.** `resolveDomainNode` (`packages/server/src/domains.ts`) resolves as the person asking, `/` too, which named every root page.
`domainsRefusal` asks for *Culture and hostnames* at the page, the verb the back office's save asks for, and the five commands ask for
*Pages*, its section, rather than *Content*. There is no `domains` command for a hosted site, so nothing to change with `--profile`: there
the back office's own address is the way, and it asked for the same already. Beyond the criterion:

- `domains undo` puts a whole file back, so it is refused unless the person may change every page that differs (`undoRefusal`).
- `domains apply` changes any page, so it needs the permission on every page.
- `set`, `clear` and `undo` still apply the whole file, as a boot does, and report only the pages the person may open.

**Used by.** `createReferencePort` (`packages/server/src/adapters/references.ts`) takes who asks, and judges each item where the workspace
of the request has it (`openable`, which `863` made for the commands). `total` counts all, and each one withheld has its own row, last, so
the client's pages and its dialogs before a delete need no change: *An item you may not open*. The pages below one being deleted come as
ids the client asks the names of, so `item/document` answers an id of nothing with *A page you may not open*
(`packages/api-management/src/withheld.ts`). `are-referenced` answers only which of the ids asked for are in use, and is as it was.

Someone who may open everything (`opensEverything` in `content-commands/reach.ts`: every start folder is the top level, their groups give
the four sections, and one of them reads every page, with no page set apart) is answered a page of the list at a time, as before. For
anyone else the whole list is read and looked through, 400 ids to a statement (`inChunks`). An item 5,000 pages use, on a
laptop: 43 ms on SQLite and 90 ms on Postgres, against 3 ms and 11 ms a page at a time.

**Suggestions.** `resolveWithin` where a path was resolved for anyone: `content inspect`, the `media` commands, `workspace undo`, `copy`,
`update` and the check of who else changed a page, `seo set`, `entries list` and `export` with `--page`, `users groups access`, `users groups update`, `site
export --subtree`, and comments and translation, which gave the keys of pages of one name. The workspace routes, comments and translation
find a key as before (`resolveNamed`) and check it themselves. A media item outside the start folders is *not found*, as a page is.

**Sections.** The Management API asks for *Pages* for every page (story 385), so `content/query` and `content-items` on a hosted site, and the
back office's `content-query` address, ask for it too.

**Also:** `content unschedule --descendants` in a workspace (`865`) named the pages below with a time in Main, those the person may not read
among them. It leaves those out.
