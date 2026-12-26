# 905 — The last lists that name what someone may not open

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 893, 894

## Story

As an administrator who limits people to part of the site, I want no list or refusal to name what is outside it, so that a limit holds wherever they look.

## Context

Found by reading while building `894`, 2026-12-26; none is reproduced yet. The maintainer asked for every bug found to be fixed in 0.116.0.

1. `GET relation/type/{id}` names both ends of every relation to anyone with *Content*.
2. `crombolo users groups access show` names every page a group has a rule on.
3. Form entries name the pages they were sent from.
4. "Used by" can name a page made in a workspace the person is not in, where it is within their start folders.
5. What refuses a discard, an undo or a move in a workspace (*content types it made are used by…*) names pages without asking who is told.
6. `crombolo media folder new` says that a path outside the start folder is a file, or that two items share its name.

## Acceptance criteria

- [x] A test shows each first, or the story says why it isn't one.
- [x] Each names only what the person may open, and counts the rest without a name, as `894` does.
- [x] Nothing is refused, deleted or allowed differently: only what is named changes.
- [x] The same here and with `--profile`, in Main and in a workspace.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes under *Security*.

## Implementation

`tests/limited-lists.test.ts` failed on five of the six before the change; the fourth is not a fault. Who is told what is decided in one
place, `packages/server/src/openable.ts`, which `894`'s lists use too: the section, the start folder, a page's own permission, and for a
page a workspace made, whether the person may use that workspace.

1. **Relations.** The list was already worked out whole for each page of it, so each end is judged for everyone. Relations with both ends openable
   come first, then the rest in the order of the names shown.
2. **A group's pages.** `hidden` counts the pages below that are left out. The page above that sets the permissions, where the person may
   not be told of it, is still an object with a `path`, *a page you may not open*, so that an older command prints a sentence.
3. **Form entries.** The page keeps its key, which the filter needs. Not having *Pages* hides nothing here: whoever handles the entries is told
   where they came from, within their start folders, as `--page` already took a path from them. The CSV names no page.
4. **"Used by" and a workspace's own pages.** Not a fault when this was built: *Used by* read Main's values only. Since `891` it is asked in the
   workspace too. Asked in Main, no page a workspace made is named or counted; asked in the workspace, its pages are named only where the person
   may open them there, and the rest counted (`openable`, given the workspace). A test holds both.
5. **What refuses a discard, an undo or a move.** The three carry the items rather than their names. The same words in a refused
   update from Main, copy, undo of a change and staging (*2 pages of it exist ("News" and 1 you may not open)*) are said to the person as well.
6. **`media folder new`.** What the person may not be told of is as if it were not there, so making a folder there is refused as anywhere outside
   the start folder. Where two items share a name and they may be told of one, that one is used, as every other media command does.
