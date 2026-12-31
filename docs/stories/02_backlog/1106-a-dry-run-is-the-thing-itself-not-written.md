# 1106 — A dry run is the thing itself, not written

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1088

## Story

As someone about to publish, import or upgrade, I want what a dry run says to be what will happen, so that I am never told yes by one piece of code and no by another.

## Context

Asked for by the maintainer, 2026-12-30, after [one place for each rule](../../proposals/one-place-for-each-rule.md): the other places where one thing is done by two pieces of code.

`1019` was a publish told yes that was then refused, mended by more checks beside the work. Work that can't be taken back is why checks are written apart. The rest can be the thing itself.

Read in the code of the 0.118.0 branch, nothing run. 131 files in `packages/*/src` name a dry run, a rehearsal or `checkOnly`, not 164, and 78 files under the command line's `commands/` name `dry-run`. They are of four sorts:

**1. The work, taken back.** They already do what this story asks.

- A publish, of a workspace, a release or a request (`rehearse`, `Rehearsed` in `workspace-merge-run.ts`).
- An import (`rehearsePublish`, `packages/transfer/src/import.ts`), but only once nothing is left to answer.
- A sync of types (`DryRun`, `packages/schema/src/sync.ts`), the dictionary (`dictionary-transfer.ts`), staging again (`staging-again.ts`) and handing a workspace over (`workspace-handover.ts`).
- `content new`, `update`, `block` and `publish`, for pages and Library items (`place.tried()`, `packages/server/src/node-operations.ts`).

**2. Checks beside work in the database,** which can say yes where the work says no.

| What | Where it stops |
| --- | --- |
| Moving, ordering, binning and copying pages, and deleting them from the bin | `operations.ts`: after its own checks, before the write |
| The same for media, but for copying | `media-operations.ts` |
| Moving, binning and copying Library items | `content-commands/library-items.ts`: checks of its own. The operation isn't asked |
| Pages checked with `checkOnly: true` | `commit` in `operations.ts` stops before it writes. `'undone'` writes and takes back. There are two answers to one question |
| What an undo would do | `preview` in `changes-api.ts`, and `checkRevert` in `revert.ts` |
| An import with something still to answer | `import.ts`. A check also stages into a new workspace, and the run into the one named, so the check can miss a conflict (`1095`) |

**3. Lists of what would go,** at the command line: `users groups remove`, `languages remove`, `webhooks remove`, `api-client remove`, `entries delete`, `forms remove`, `extension purge`, `types export`, `commerce stock` and more. Most say what they found and stop.

**4. What can't be taken back:** files written, packages installed, e-mail, another site asked, `database move`. Those stay checks.

## What it waits for

- **`1093`,** which makes the operations of the three trees one. Without it, the second sort is mended three times and then written again.
- **`1089`,** for the undo's preview, and **`1095`,** for the import's. `1181` counts on a dry run that is the check and nothing else, and builds on `1095` for it.

Steps 1 and 2 are firm. Steps 3 and 4 wait for `1093`, and step 5 for `1089`. The import's row is `1095`'s to mend, and is only listed here.

## To decide

Nothing. A dry run answers as it does now, but where it was wrong.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

**What is in this story.** Asked for of every dry run, with a test of each reason it can refuse for, it is an L and more. This plan keeps the list and the second sort, where people are told yes and then no. The third sort is proposed as a story of its own in a later release: those commands change settings and people, few can be refused, and none is known to have said something wrong.

1. **The list first,** `docs/architecture.md`, heading *Dry runs*: a row for each, with its sort, what in it can't be taken back, and the test that holds it. `tests/dry-runs-listed.test.ts` fails first: it reads the command line's flags for every command with `--dry-run`, and the source for every `dryRun`, `checkOnly` and `rehearse` that an operation takes, and fails for one that has no row.
2. **One way to take work back:** `takenBack(db, work)`, in `packages/data`. It runs `work` in a transaction, throws at the end and answers what it returned. `CheckedOnly` in the Library's operations, `Rehearsed`, `Undone`, `Tried`, `DryRun` and `tried` in `bundle-install.ts` use it, a commit for each package. The one who calls it gives the work a sink that tells nobody.
3. **The three trees:** `createTreeOperations` (`1093`) takes `dryRun`, does the work and takes it back. The checks that stop early go, but for media's work in the background: more than 5,000 items are checked and counted, as holding Main while they are written and taken back would stop everybody. The row says so. `checkOnly: true` goes for pages, and `'undone'` is the only way.
4. **The Library's commands** ask the operation for their dry run. `needLibraryVerb` and `refuseBinned` stay only where they give a better sentence.
5. **An undo's preview.** What is in the way is still read from the database, as the screen asks for it each time it is opened. Where nothing is, the undo is done in its transaction and taken back, and what it refuses is said in the preview. Files aren't written: they are compared.
6. **The sequences of `938`:** before each publish and each operation on a tree, the same is tried as a dry run where it has one, and the two answers are compared. It is on for the kept sequences and for a part of the random ones, so that a night's run isn't much longer.

**Which tests hold it as it is:** `dry-run-says-what-it-would.test.ts`, `transfer-rehearse.test.ts`, `content-tree.test.ts`, `cli-content-tree.test.ts` and the commands' own.

**What is risky, and how it is tried**

- **Something told before it is taken back:** a cache emptied, a live event, a file removed. One helper in `tests/support/nothing-written.ts` takes every table's rows, the site's files and what was sent, before and after, and compares. Each row of the first two sorts is run through it.
- **The numbers a database gives out** can move on when work is taken back. The helper leaves them out by name.
- **Locks.** A dry run now holds the tree's lock as the work does. The benchmark times a move and a bin of a large branch, tried and done.
- **While editing is paused** a dry run that answers today must still answer, though it now writes: it has a test.
- **The random runs find an old difference.** Each is a story, with its sequence kept.

**Several servers and an upgrade.** Nothing is stored, so neither is affected.

**Size:** M without the third sort, L with it.

## Acceptance criteria

- [ ] `docs/architecture.md` lists every dry run and rehearsal, with whether it is the work taken back or checks of its own, and what in it can't be taken back. A test failed first, and fails for one that isn't listed.
- [ ] Work is taken back in one way, by one function.
- [ ] Moving, ordering, binning, copying and deleting from the bin, for pages, media and the Library, and an undo with nothing in its way, are tried by doing them. Each that stays checks says why in the table.
- [ ] For each of those, a test makes the real thing refuse for every reason it can and shows the dry run refuse for the same reason in the same words, and the reverse. It runs on SQLite and Postgres.
- [ ] A dry run writes nothing: no row, no file, no event, no webhook, no e-mail, no change in what another server reads. Shown by a test that compares the site before and after each.
- [ ] A dry run holds a lock no longer than the real thing would, and answers while editing is paused where it does today. The large benchmark of `945` is no slower than `951` would notice.
- [ ] The answers of each `--dry-run` at the command line and in `-o json` are as they were, but where it was wrong. Each of those is in the release notes.
- [ ] No function of 150 lines or more has arrived or grown.
- [ ] The lists of the command line are in the table, and the story that takes them on, if there is one, is named here.
- [ ] No new `crombolo` command, no operation and no migration, so nothing joins the pairs of `938`. The sequences try a dry run before each publish and tree operation, and compare it with what then happens.
