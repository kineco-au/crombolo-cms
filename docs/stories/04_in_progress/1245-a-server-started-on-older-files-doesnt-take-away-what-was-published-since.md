# 1245 — A server started on older files doesn’t take away what was published since

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who hosts a site on more than one server, I want one started from an older image to leave alone what was published since the image was made, so that a template published in the back office isn’t taken away by a restart.

## Context

Found on 2026-12-31 by reading, while `1157` was planned. As a server starts, `reconcileSiteFiles` compares the files on its disk with the list the database keeps (`493`) and records each difference as *Changed outside the back office*. A server behind on types records nothing, nor does one with `CROMBOLO_SYNC_SCHEMA_AT_BOOT=false`. One with the same types that lacks a template published since would record it as deleted.

It can’t happen on one server that keeps its disk. It is for a second server, a container started again from its image, or an image rolled back.

## Plan

1. A test that starts a server on the folder as it was before a component was added and a template changed.
2. What it shows goes to the maintainer before anything is mended: today a deploy takes a template away by leaving it out of the folder, and somebody may rely on that.

## Acceptance criteria

- [x] A test shows what such a start records, for a second server and for the same one started again, on SQLite and Postgres.
- [x] What is to happen is decided, and written here.
- [x] A start and a workspace's opening record nothing a folder is only behind on, and what somebody changed in it as before, on SQLite and Postgres.
- [x] The two servers no longer record the opposite of each other.
- [x] `crombolo types sync` records the site's files, by the rule of a start.
- [ ] `crombolo site deploy` takes a file away by leaving it out. *(It puts an earlier text back. It has never taken away a file it only lacks: `837` asks for `--delete-file`. Left so, as the change would take files away that stay today.)*
- [x] No new command. The docs and release notes have it, with what a deploy has to add.

## What the tests showed first

`tests/started-on-older-files.test.ts`, failing on SQLite and Postgres. A workspace adds a component and changes a page type's template, and is published on one server. The other has a folder copied before that.

| The other server | What happens |
| --- | --- |
| Started on the older folder, with the same types | Its start records *Changed outside the back office*: the component removed, the template as it was before |
| The same server started again on the older folder | The same |
| Running all along on a disk of its own | Nothing, until a workspace is opened there: then the same |
| Started on older types too | Nothing at the start. The same once a workspace is opened there |

After the first two:

- The list the database keeps of Main's files no longer has what was published, and a workspace opened on that server has the older files.
- The first server's disk keeps the published files, and its visitors go on seeing them. No file is taken off another server.
- A workspace opened on the first server then records the opposite, so the list has them again. The two go back and forth, a change in the history each time.
- The recorded change keeps the text of what went.

So it needs no start: `reconcile` in `workspace-schema.ts` does it each time a workspace is opened.

`1098` and `1220` change none of this: the files a publish puts in place are the publishing server's folder's. A public file is untried, as `1221` hasn't landed.

## Decided (2026-12-31)

A start and a workspace's opening take a folder that is behind as behind: an earlier text of Main's isn't recorded where the folder isn't known to have had Main's text as it is now, nor a missing file where it isn't known to have had it. What Main never had is recorded as before. A deploy number was not chosen; it is left to `1157`.

## Implementation

- **The decision** is `nextForOutside` (`packages/server/src/outside-decisions.ts`), a pure function of the folder's text, Main's, whether Main had the folder's before, and what the folder has had, tried by a table. `reconcileSiteFiles` asks it unless it is told the folder is `whole`.
- **What a folder has had** is a note in it, `.crombolo/files.json` (`folder-note.ts`), so there is no migration. The id `1220` gives a folder didn't serve: it says where a server is now, and a copied folder has the same one. A note copied into an image is as old as the image's files, so the folder is still found behind.
- **The note is written** each time the folder is compared, as a publish puts files there, and as a component, stylesheet or script is saved in Main. A move of a route or an action in Main is noted at the next comparing.
- **Definitions** (`.type.ts` and `schema/`) are recorded as before: the sync has already said whether this folder's are Main's.
- **`crombolo types sync` recorded no files at all,** though `docs/changes.md` said so: it had a copy of the sync without that part. It has it now, by the rule of a start-up, as `types new`, `languages add` and the like, which did record.
- **An import or an undo run on a server that is behind** still takes that folder whole, and so records what it lacks. So does its first start while an import is pending.

**What a workspace opened on a server that is behind starts from:** the site's list, so the published files. That server's own disk is older until `1157`, so it draws the older template in Main, and a workspace that changes one of those files is told there that Main changed it too when it is published from that server.

No operation or command is added, so there is no new pair of operations. Public files are untried: `1221` puts them in a table of their own.
