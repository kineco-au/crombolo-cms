# 980 — A staged import keeps people’s edits, as the check says

**Epic:** K — Moving content · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 979

## Story

As an editor, I want a deploy to leave the words I changed, so that my work isn’t undone each time.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced by `tests/staged-imports-keep-edits.test.ts`: straight to Main every case held, and staged each one put the file’s side back.

Written straight to Main, an import remembers what the last one brought: a field only an editor changed is kept, and one both changed is asked about (`163`). Staged, it is measured from Main as it is now (`695`, taken as a default and not asked), so the file’s side of every difference is taken. The check still says that those fields are kept.
On a site whose Main is changed only from a workspace, `site apply --to-main` puts each edited field back at every deploy, with nobody asked.

**Decided by the maintainer, 2026-12-28:** a staged import keeps edits as one straight to Main does.

- It remembers what it brought once its workspace is published, and the next compares three ways.
- Where both sides changed a field, it stops and asks, unless `--resolve` or `--resolve-all` answers. `--resolve-all take-bundle` is how a pipeline has the file win.
- The first import after the upgrade has nothing to compare with: the file wins that once, and what it replaced is listed.
- `--keep-edits` (`877`) is as it is: it keeps what was changed in the import's own workspace.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] What the check says of each field is what happens, staged, published and with `--to-main`.
- [x] What stops an import straight to Main stops a staged one, or is named in the workspace.
- [x] A field only an editor changed in Main is kept, one only the file changed is taken, and one both changed stops the import, naming it, for values, names, places and orders.
- [x] What an import brought is remembered when its workspace is published, not when it is staged, and forgotten when that is undone or discarded.
- [x] The first import with nothing remembered takes the file's side and lists each value it replaced, in the check, the answer and the workspace.
- [x] The release notes say that a pipeline may now stop, and what to add for the file to win.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

Tests: `tests/staged-imports-keep-edits.test.ts`, on SQLite and Postgres. The behaviour is in [content transfer](../../content-transfer.md#what-a-staged-import-remembers-story-980).

- **One comparison.** `checkBundle` (`packages/transfer/src/check.ts`) decides for both ways in. With `staged` it compares what the file has live, takes the file's side
  where nothing is remembered and names it (`replaced-here`), leaves out an item with an unfinished draft without asking about it, and asks about an order both changed.
- **Before anything is staged.** `installBundleContentAs` and `checkBundleContent` (`packages/server/src/bundle-install.ts`) run it wherever the import is to go into a workspace. A `local-edit` or a `move-refused` stops there. What else would stop an
  import straight to Main is named.
- **What it decided is what is staged.** The plan goes with the import to `stageSite`, whose fields, names, places, drafts and orders follow it.
- **Remembering.** `SiteSnapshot.brought` is held in `change_source_staged` with the workspace, and `runWorkspaceMerge` records it in `content_applied` under the change the publish makes. An undo straight to Main reverts those rows, also where the
  change has no pages (`importsForgotten`). One held in a workspace keeps them as they were before (`undone`), and records that as it is published.
- **No migration.**

Choices:

- An import that finds nothing to change here is remembered at once, though no workspace is published for it. Without that, one whose file and Main are alike would count as the first import for ever.
- `--keep-edits` makes the same comparison with Main. What it does with edits in its own workspace is as it was.
- An order both changed stops only a staged import. Straight to Main an order somebody changed is kept, as `163`, `947` and `984` have it.
- A place the first import gives an item where its type isn't allowed is staged, and named as the workspace is published, as before.
