# 1202 — The document repository is modules behind one class

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1186, 1088

## Story

As a maintainer, I want `documents.ts` to be a class that calls modules, a group of methods at a time, so that a fault in schedules isn't looked for in 11,000 lines.

## Context

Item 14 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md).

**A refactoring: nothing changes for people.** Measured with a script over the class and read on 2026-12-31, at `552a0b692`; nothing was run. `1088` and `1123` (0.118.0) take code out of this file first.

`packages/data/src/repositories/documents.ts` is 10,785 lines: about 800 of types and small functions above the class, the class of 9,649, and 212 below it, `deleteNodeRows` (158) among them.

| Group | Lines today | Length | Asks of the rest of the class |
|---|---|---|---|
| Clearing old versions, and deleting one | 7098–7397 | 296 | nothing but what is shared |
| Deleting a node's rows | 10612–10776 | 165 | nothing: functions already |
| Types, properties and languages | 7980–8543 | 536 | whether a type varies; how live a page is |
| Values: read as of a version, read now, stored | 8544–9158 | 600 | the row a workspace has of a page; types |
| What stops a publish: validation | 9160–9340 | 175 | types, values |
| Events, language rows, what is edited | 9808–10571, 9959–10053 | 738 | types, values, the names a version has |
| Names: free, arriving, renamed | 7452–7890 | 421 | `#load`, the draft's head |
| **The seven of this story** | | **2,931** | |
| Reading and history | 3120–3582 | 446 | much |
| Reading what is published, current and in draft | 3584–4090 | 500 | much |
| Saving, and converting history | 4092–4662 | 559 | much |
| Publishing | 4664–5235 | 562 | much |
| Rolling back | 5237–5876 | 625 | nearly all |
| A page in a workspace, and its merge | 1245–3118 | 1,825 | nearly all |
| Bin, delete, move, copy, sort, restore | 5900–6847 | 908 | much |
| Live, tree and the rest | 6849–7096, 9361–9806 | 675 | much |

**What was wrong in the outline.** The schedules it began with are gone: only their rows are deleted here now. Types and properties, which values, validation and events all stand on, weren't among its seven and must come before them. And its first seven don't bring the file under 6,000: these bring it to about 8,000. Under 6,000 needs reading, saving, publishing and rolling back as well.

**What the groups share, and how it is passed.** One object, `DocumentsOn`, made in the constructor, in place of the private fields:

- **Fixed for a repository:** `db`, `nodes`, `nodeState`, `nodeId`, `kind`, `objectType`, `recycleBin`, `intake`, `workspace`, `mainOnly`, `inTreeLock`, `reads`, `taken`.
- **How it reads and writes:** `read`, `settled`, `written`, `holds`, `queueForSearch`, `assertMayWrite`, `withTree`, and `hand` and `held`, which are asked each time and never kept.
- **`child(tx)`,** the same on a transaction, inside the lock.
- **`rest`,** what a module still asks of the class (`workspaceDocument`, `load`, `draftHead`), bound to it. What is left in it at the end says how far this went.

Three rules, since each breaks quietly:

1. **A module is given `on` with each call and keeps nothing.** `atomically`, `inWorkspace`, `reading`, `ofKind` and `writingTogether` each make a new repository with another handle, workspace or read-ahead. A module that kept the first would write outside the transaction, or read Main in a workspace.
2. **What `#asHere` remembers in `#here` is one for each repository** (8718). It lives on `on`, not in a module, where it would be one for all.
3. **What is read through `#read` today is read through `on.read`.** Asking `on.db` instead answers right, and sends a statement for each page.

A private method can't be reached from another file, so a method that moves goes whole: its callers in the class call the module. Public ones stay on the class and hand on.

## To decide

**How much of the file is taken apart in 0.119.0.** The proposal was accepted whole; read closely, its second half costs more than it gives now. Nobody using a site sees either.

| | Means | For | Against |
|---|---|---|---|
| **A, the seven groups now, the rest as a story of its own later** (recommended) | `documents.ts` goes from 10,785 lines to about 8,000. Reading, saving, publishing and rolling back follow once `1093`, `1176`, `1185`, `1232` and `1235` are built | What moves is what stands by itself. The groups those stories rewrite aren't moved just before they are | The file is still long at the end of 0.119.0 |
| **B, all of it now** | Under 6,000 lines | Done once, as it was accepted | Twice the size. Each of the five other groups asks much of the class, so `this.` mostly becomes `on.`; five stories wait longer, then change what has just moved |

## When it is built

After `1088` (0.118.0) and `1186`, beside `1197` to `1201`, which are in another package. Before `1191`, `1093`, `1175`, `1176`, `1185` and `1232`. `1191` changes `#mergePage`, which stays in the class; the two aren't built at the same time, because this one changes the calls inside it.

The bin and tree groups are `1093`'s, whose plan moves them into modules as this one does the others. It follows the shape made here.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Measure again after `1088` and `1123`,** and put the table right. Firm: the shared object, the rules and the first five groups. Waiting: events and names, which stand nearest to what `1088` moves to `places/`.
2. **Tests first, on the code as it is.** `tests/documents-statements.test.ts`, on `tests/support/query-count.ts`: how many statements a read, a save, a publish, a rollback and a clean-up send, for one page and for fifty, in Main and in a workspace.
3. **`packages/data/src/repositories/documents/on.ts`:** `DocumentsOn`, and the class reading its fields from it. No group moves. The largest risk is here, and alone.
4. **`documents/rows.ts`,** a move: the row types and small functions above the class that more than one group uses. `documents.ts` goes on exporting what it exports.
5. **A group for each commit,** by what each needs: `deleted-rows.ts`, `old-versions.ts`, `types-of.ts`, `values.ts`, `publish-stops.ts`, `events.ts`, `names.ts`. Values are two commits, reading and storing.
6. **Lifted from what moved, a commit each, with a table and no database:** which versions a clean-up keeps (from `#pruneVersions`); which rows a value is stored as (from `#appendValues`); which names are free, given those taken. `validateValues` is a function already, and gets a table.
7. **The guard tests.**
   - `tests/keys-per-workspace.test.ts` counts two queries by key in `documents.ts`. The one in `#seenBelow` goes to `documents/names.ts`: one each, with the reason split.
   - `tests/open-workspaces-read.test.ts` counts one reader of workspaces there, in `deleteVersion`: it goes to `documents/old-versions.ts`.
   - `1186`'s list: `#mergePage` and `#rollbackRows` stay where they are, and nothing that moves has 150 lines of its own.
8. **A test over the source:** nothing under `documents/` imports `documents.ts`, or keeps anything outside a function but constants.
9. `docs/development.md` says what is in the folder.

Deleting a node's rows goes table by table, in the order of the foreign keys, one statement for each, on purpose (story 246). It moves as it is.

**What may break.** The three rules above. Step 2 finds the third; `publish-whole-or-nothing`, the random stops and the pairs in a workspace try the first. This is the data layer, so each commit is tried on both databases, not only the last.

**Size:** L.

## Acceptance criteria

- [ ] `tests/documents-statements.test.ts` is written and passes before anything moves, and its counts are the same after.
- [ ] Each of the seven groups is a file that the class calls, given what is shared with each call. The class's public methods are the same: `bun run check` passes with no caller changed.
- [ ] `documents.ts` is under 8,300 lines, with the figures here, and what is left in `rest` is listed.
- [ ] What a clean-up keeps, the rows a value is stored as and the names that are free are tried by tables with no database.
- [ ] `page-history`, `published-names`, `page-names`, `rollback-names`, `block-validation`, `workspace-languages`, `media-history`, `media-scale`, `large-change` and `publish-whole-or-nothing` pass unchanged.
- [ ] The large benchmark of `945` is no slower than `951` would notice.
- [ ] A random run of twenty minutes on each database finds nothing.
- [ ] The tests there were before pass on SQLite and Postgres. None is changed but the two lists of step 7.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases. No operation is added, so nothing joins them.
- [ ] `bun run generate` changes nothing. No command, setting or migration is added.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now.
