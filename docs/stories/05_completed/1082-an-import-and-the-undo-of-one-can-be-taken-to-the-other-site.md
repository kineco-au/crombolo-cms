# 1082 — An import, and the undo of one, can be taken to the other site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1049

## Story

As somebody who runs two copies of a site, I want an import I undid to be undone on both, so that they are the same again.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **The undo of an import** can't be fetched (`bundle-before-files`), or its Library folder stays on the other site.
- **Imported again after being deleted for good:** what was deleted stays in the other site's bin, unsaid.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

An import made before the files of changes were kept can't be carried whole; it still says so.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Plan

**In the code today** (read and not run)

- **`bundle-before-files` is the test's, not the site's.** `crombolo site revert` ends by filing the site's files under its run (`filesAndWordsBack` in `bundle-install.ts`), and its change is then given. The harness undoes an import by `revertRun` alone (`reverted` in `tests/support/operation-site.ts`), which does only the content.
- **The Library folder.** The undo bins the folder and records it, and `exportChange` skips folders. It is the fault of a binned folder in `1078`.
- **Imported again after it was deleted for good.** The cause is not found by reading. The import records the item as made, and `stagePage` takes a made item out of the bin. Look first at whether the change has a row for it.
- After `1120` an import lands in a workspace, and its undo is that of any change (`crombolo revert`). `site revert` is left for a new site's first content, an extension's, and imports from before the upgrade.

**What is changed, in order**

1. `reverted` in the harness calls `revertImport`, as the command does. Run the sequences: what still fails is the product's.
2. The folder goes with `1078`'s step for Library folders, taken out and binned.
3. The third, once its test shows where it stops.
4. An undo still being finished has no files under its run yet. The refusal says that, and not that it is from before files were recorded.

**Tests.** The three kept sequences, off the list, failing first. `tests/import-undone-carried.test.ts`: a real `site revert` of an import with files, taken by a second site, files and all; and one of an import from before files were recorded, still refused. Both databases.

**What may break.** The harness's undo of an import does more than before, so other sequences may show faults of `1139`. Those go there.

**Goes after** `1078` and `1124`. Step 1 can go at once, and `1139` needs it.

**Size:** S, not M, if the third is as small as it looks.

**Three more, found 2026-12-31** from twenty minutes of random sequences on each database, on the code of `1098`. The code before `1098` does the same, so they were there. The first two pass here and are kept; the third doesn't:

- **Seed 341259493,** media: `Main: import Before`, `Main: bin Before`, `Main: the days pass`, `Main: import Within`. What is imported again isn't on the second site.
- **Seed 341265676,** media: `one workspace: delete Below`, `Main: import Below`, `one workspace: go live`, `Main: import Above`. It stays in the second's bin.
- **Seed 341260014,** pages: `Main: import Deep`, `Main: delete Deep`, `another: import Down`, `Main: undo step 2`. It is `1078`'s, and on its list: Main's undo puts back *Deep* alone, as a workspace has the imported pages by then, and on the second site they were binned with *Deep* and come out with it.

## Acceptance criteria

- [x] A test shows each fault first, committed failing. The refusal of an undo still being finished has a test written with it.
- [x] The undo of an import is taken as any change is. What can't go with it is named, and the rest goes.
- [x] What an import makes again comes out of the other site's bin.
- [x] Each sequence kept for these passes and is off the list, and stays as a test.
- [x] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [x] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [x] The pairs and sequences undo the files of an import too, and a file saved between an import and its undo joins them (from `1139`).
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What failed first,** on SQLite and Postgres: the kept sequences, once the harness undid an import as `crombolo site revert` does. The other site answered that it held the undo, and the second import, already. The refusal, and a file saved in between, have tests written with the change.

**The cause of the first and the third was one.** The undo of an import, and another import of the same bundle, were recorded with the bundle's id and no key of their own, so all three were one change to the other site.

- `TransferRunRepository.start` gives such a run its own key: an undo of a `bundle` or `replace` run, and an import of a bundle that was imported here before. A run that is expected, or of members and users alone, is as it was.
- `travellingKey` (`packages/data/src/repositories/changes.ts`) reads an undo that has none by its own id, so one recorded by an earlier release can be sent too, with no migration. A second import that an earlier release recorded can't be told from the first, and is still held as it.
- `asNeeded` names the bundle, not the second import, in what a later change depends on: the other site may have imported it itself.
- Reporting the bundle's id as served covers every import of it (`served-changes.ts`, `served-schema.ts`), as before.
- An undo still being finished is refused with `409 undo-not-finished`; the conformance check takes the new code.
- **The Library folder** went with step 5 of `1078`, built on this branch as commits of its own.

**Pairs and sequences.** The random sequences have three more things to do, on the mixed site: import a file with files in it, save a file it wrote, and save another. The import and each save, in Main and from a workspace, with the import undone after, are four kept sequences. The table of pairs is of pages, media and the Library, and has no file; its undo of an import is the command's now. These are no operations of the product: none is added, and no command.

Tests: `tests/import-undone-carried.test.ts`, the kept sequences, and three rows of `tests/second-site.test.ts`.
