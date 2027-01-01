# 1312 — An undo of a restore gives the page back the name it had

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor who undoes a restore, I want the page to have the name it had before, so that the undo leaves nothing of the restore behind.

## Context

A page restored to a place where its name is taken is given another: *Members* becomes *Members (1)*. Undoing that restore puts the page back in the recycle bin, and it stays *Members (1)*. The undo's answer doesn't say so. Found 2026-12-31 by a random sequence (`938`, seed 114416504), and seen on 0.117.1 too. Nothing else is lost.

## What to build

- The undo puts back the name the restore changed, unless the name was changed again since.
- Its answer says what it did with the name either way.

## Implementation

- **Test first:** `tests/undo-of-a-restore-name.test.ts`, where the two cases that undo a page's new name failed: nothing was said of it. The names in each language are in the same file, as a table. The command line is in `tests/restore-is-a-change-cli.test.ts`.
- **Why it kept the new name:** the undo brought the earlier version back with its name, and then gave every page out of the bin a free one (`739`). The page goes to the bin only after that, so it counted as standing beside the other. `revertRun` is now told which pages go there (`beside.toBin`) and leaves their names.
- **What it says:** *Has the name it had before: "Members".*, in `left`, so in the dialog, in `crombolo revert` and in its `--json`, before the undo and after it. `namesBack` (`packages/server/src/names-back.ts`) decides it from the names before the restore and now, in each language.
- **An undo put in a workspace** gives the name back there, and the publish puts the page in the bin under it.
- **A name changed again since** is a later change to the page, so the undo is refused and names it, as it was. The name is left. Nothing was built for it.
- **Only a page is renamed by a restore.** Media, a Library item and a Library folder keep their name beside another that has it, and the undo has nothing to say of it.
- **The pairs and sequences of `938`:** no operation is added. The kept sequence stays as a test.

## Acceptance criteria

- [x] A page restored under another name, and that restore undone, has the name it had, in the bin and once it is restored again. `tests/undo-of-a-restore-name.test.ts`.
- [x] A name changed since the restore is left, and the undo's answer says so: it is refused and names the page.
- [x] It is tried for what is restored so: a page, a media item, a Library item and a Library folder. The same test, for each. Only a page is given another name.
- [x] The command line's undo says the same of the name as the back office. No new command. `tests/restore-is-a-change-cli.test.ts`, in a site's folder and with `--profile`.
- [x] The kept sequence *restored under another name, and that undone* passes, and its entry is off the waiting list (`tests/support/operation-pairs-waiting.ts`).
- [x] The same tests pass on Postgres. `undo-of-a-restore-name` and `operation-sequences` do; the command line's test was run on SQLite only.
