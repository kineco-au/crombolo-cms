# 1206 — What is done straight in Main is a finished change, told at once

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1119

## Story

As somebody who passes one site's changes to another, I want each thing done straight in Main to be a change as soon as it is done, so that nothing waits on a clock and what uses it afterwards isn't passed on before it.

## Context

Found 2026-12-31 by people who host Crombolo, running two sites on 0.117.0 with one passing its changes to the other, and reproduced by them alone. Here `#closeOthersOn` and `EDIT_WINDOW_MS` were found in the code (`packages/data/src/repositories/changes.ts:772` and `:75`) and nothing was run.

**What happens.** On a site whose host reports changes served, a data type is moved into a folder in Main, which `1020` allows again. In a workspace, a page type is made with a field of that data type, and published.

The move sits in the person's open `edit`, with no `closedAt` and no `Crombolo.ChangePublished`. The published workspace imports the data type from its new folder but doesn't change that file, so `#closeOthersOn` doesn't close the edit. Whoever passes changes on sends the workspace first, and the other site refuses it: "properties.x.type: imports ../data-types/Folder/xDataType.type.ts, which this site does not have". The edit closes only when its author next edits more than ten minutes later, or another change touches the same file: on a quiet site it may never be told.

Seen in one of their runs and not isolated, probably the same cause: the move arriving after a change that already put the type in its new folder is refused, "is also the alias in …: an alias is one type's, wherever its file is".

**The gathering itself.** A person's direct edits in Main gather in one change until ten minutes pass with none (`docs/changes.md`, "Direct edits"). There is no timer: it closes at their next edit after that, or when another change takes a file it holds. Until then nothing is announced. For each item the change keeps how it stood before the first save and how it was left, so the saves between are not in it, and undoing it undoes the whole ten minutes.

A restore is a finished act since `1015` and an import since `1025`, and a change with no workspace (`1148`) is closed when it is published. In 0.118.0 Main takes pages, media, Library items, types, components and the dictionary only from those (`1119`). What still gathers is little: by `1119`'s table, folders of the Library, blueprints, a type moved in its tree, member types and languages. That list is from the docs and is checked first.

## Decision

**Decided by the maintainer, 2026-12-31, in two answers.** First: a type, data type or folder moved in Main is a change of its own, closed and announced at once. Then, of the ten minutes: "That time based change logic seems potentially lossy. Should we include all changes ie a change for each save with rollups?", and the first of three options: **every act that still writes straight to Main is its own change in 0.118.0, the gathering goes, and the rollup in the list of changes is a story for 0.119.0** (`1209`).

Not taken: the edit still gathering, with a published workspace closing first any open edit that holds a file its own files import; and moves alone, with the ten minutes left for the rest.

## Plan

An outline, settled when it is built, after `1119`.

1. **The list.** Every act Main still takes straight, from `tests/every-change-has-a-place.test.ts` and `NOT_RECORDED` in `tests/support/operations.ts`, with what records it today: a change of its own, the person's open edit, or nothing.
2. **Each is a change of its own:** recorded, closed and announced (`Crombolo.ChangePublished`) in the act's own transaction, with the words the list of changes has for it. Moving a type, a data type or a folder of them; a Library folder made, renamed or moved; a blueprint; a member type; a language; a dictionary word where one may still be set in Main.
3. **The gathering goes:** `EDIT_WINDOW_MS`, closing at the next edit, and `#closeOthersOn`, which is there only because an open edit could span somebody else's change. An edit left open by 0.117.0 is closed and announced by the upgrade, as it stands.
4. **Undo** is of one act. "A later change to the file has to be undone first" stays.
5. A move arriving on a site that already has the type in that folder, by a later change, is taken as done and not refused over the alias.
6. From the command line, `types move`, `dictionary set` and the like answer the change they made, as `restore` does.
7. `docs/changes.md`, "Direct edits", says what is so; the remote protocol's notes say that a site passing changes on hears of each act.

Each act is in the pairs of `938` already. The second site's sequences (`1049`) gain "moved in Main, then used by a workspace that is published".

**What may break.** More changes and more `Crombolo.ChangePublished` for a webhook and for whoever passes changes on: said in the upgrade notes. A server of 0.117.0 beside one of 0.118.0 still gathers until it is restarted.

## Acceptance criteria

- [ ] A data type moved into a folder in Main is a closed change, announced, before anything else is done.
- [ ] A workspace published after it, whose type uses the data type, is passed to the other site after the move and is taken there.
- [ ] The same for a page type moved, and for a folder of types moved or renamed.
- [ ] Every other act Main still takes straight is a change of its own, closed and announced at once: each is listed here with its test.
- [ ] No change is left open to gather: the ten minutes and the closing of other people's open edits are gone from the code, and `tests/every-change-has-a-place.test.ts` fails for an act that leaves one open.
- [ ] An edit open at the upgrade is closed and announced by it.
- [ ] A move that arrives after a change which already put the type there is taken as done.
- [ ] Undoing one act leaves the person's others as they are.
- [ ] The commands that arrange types name the change they made.
- [ ] The tests fail before the change, on SQLite and Postgres, and the second site's sequences can move a type in Main and then use it.
- [ ] The release notes have it, with the upgrade note for webhooks and for a site that passes changes on.
