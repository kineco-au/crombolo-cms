# 1206 — A type arranged in Main is a finished change, told at once

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who passes one site's changes to another, I want a type, data type or folder moved in Main to be told as soon as it is done, so that what uses it afterwards isn't passed on before it.

## Context

Found 2026-12-31 by people who host Crombolo, running two sites on 0.117.0 with one passing its changes to the other, and reproduced by them alone. Here `#closeOthersOn` was found in the code (`packages/data/src/repositories/changes.ts:772`) and nothing was run.

**What happens.** On a site whose host reports changes served, a data type is moved into a folder in Main, which `1020` allows again. In a workspace, a page type is made with a field of that data type, and published.

The move sits in the person's open `edit`, with no `closedAt` and no `Crombolo.ChangePublished`. The published workspace imports the data type from its new folder but doesn't change that file, so `#closeOthersOn` doesn't close the edit. Whoever passes changes on sends the workspace first, and the other site refuses it: "properties.x.type: imports ../data-types/Folder/xDataType.type.ts, which this site does not have". The edit closes only when its author next edits more than ten minutes later, or another change touches the same file: on a quiet site it may never be told.

Seen in one of their runs and not isolated, probably the same cause: the move arriving after a change that already put the type in its new folder is refused, "is also the alias in …: an alias is one type's, wherever its file is".

A restore is a finished act since `1015` and an import since `1025`: each is a change of its own, closed and announced. Arranging types in Main is still gathered with whatever the person does in the next ten minutes. In 0.118.0 Main takes other changes only from a workspace (`1119`), and a type moved in its tree is one of the things that stays in Main, so this gathering is left for little else.

## Decision

Put to the maintainer before it is built.

- **A. A change of its own (recommended).** Moving, or putting in a folder, a type, a data type or a folder of them in Main makes a change that is closed and announced at once, as a restore and an import are. Nothing waits ten minutes. Several moves by one person are several changes in the list.
- **B. Closed by what needs it.** The edit still gathers; publishing a workspace closes and announces first any open edit that holds a file its own files import. Fewer changes in the list; the order is right only where an import says so, and the alias case above isn't covered.

## Plan

An outline, for A.

1. Each such act in Main records and closes its own change, with the words a list of changes has for it, and announces `Crombolo.ChangePublished`.
2. A move arriving on a site that already has the type in that folder, by a later change, is taken as done and not refused over the alias.
3. What else still gathers in an `edit` once `1119` is in is listed here, and each is either finished at once too or said to gather on purpose.
4. From the command line, `types move` and the like say the change they made, as `restore` does.

Each act is in the pairs of `938` already; the second site's sequences (`1049`) gain "moved in Main, then used by a workspace that is published".

## Acceptance criteria

- [ ] A data type moved into a folder in Main is a closed change, announced, before anything else is done.
- [ ] A workspace published after it, whose type uses the data type, is passed to the other site after the move and is taken there.
- [ ] The same for a page type moved, and for a folder of types moved or renamed.
- [ ] A move that arrives after a change which already put the type there is taken as done.
- [ ] What still gathers in an `edit` in 0.118.0 is listed in `docs/workspaces.md`, with why.
- [ ] The commands that arrange types name the change they made.
- [ ] The tests fail before the change, on SQLite and Postgres, and the second site's sequences can move a type in Main and then use it.
- [ ] The release notes have it.
