# 1110 — An export after a page was moved leaves one file for it

**Epic:** K — Moving content · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As a developer who keeps a site’s content in files, I want an export to move a page’s file when the page moved, so that the next apply isn’t stopped by the same page in two files.

## Context

Found on 2026-12-30 by the trial of `954`, which upgrades a site that has been lived in. Not new in 0.117.0.

`crombolo content export --all` after a page was moved writes the page's file in its new folder and leaves the one in the old. The next `site apply` stops on the repeated key (`packages/server/src/seed/export.ts`). `1085` is the other half: a branch written as files stays in its place.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Plan

**In the code today.** `exportSeed` (`packages/server/src/seed/export.ts`) works out a path for each item and writes there. It never reads what is in the folder. An item's file holds its key only where its path wouldn't give it.

**What is changed, in order**

1. Before writing, `exportSeed` reads which item each file in `content/pages`, `library` and `media` names: the key in it, else the one its path gives (`seedKey`). A media item's files, one for each language, and the `.ts` beside them are one item's; so is a folder with its `.folder.ts`.
2. After writing, a file it didn't write goes where its key is known here: an item elsewhere now, in the recycle bin, or one that a change says was deleted. A folder left empty by that goes too.
3. A file whose key is not known here stays and is named (`left`, beside a new `removed`, in the command's answer).
4. With `--root`, only files in the folder of a page named are looked at. An item written now that has a file elsewhere keeps that one, which is named: the next `site apply` would stop on the two.
5. An item whose file couldn't be read from the store, or that whoever asks may not open, keeps what it has.

Files are compared by what they are on disk, not by name, so that a change from `A.jpg` to `a.jpg` doesn't remove the new one on a Mac or Windows. A file that can't be read as a content file is left and named. An export writes over files already, so removing one asks nothing more.

**Tests,** failing first: `tests/content-export-moved.test.ts`, each of moved, renamed, binned and deleted for pages, media and Library items with those beneath them, each followed by `site apply` that changes nothing; a file of the developer's own; `--root`. SQLite is enough for the files, and Postgres for the reading of deleted keys.

**What may break.** Someone who keeps two sites' content in one folder: the other's files name nothing here, so they stay.

**Shares** nothing with the other stories of 0.118.0 but `1108`, which reads the same folder.

**Size:** M, not S.

## Implementation

`packages/server/src/seed/held-files.ts` does it, called by `exportSeed`:

- **`heldFiles`** reads which item each file names, before anything is written. It reads the folder as `site apply` does (`readSeed`), and what is below a page that has no file too. Which language's file is whose is told as an import tells it: the reading of a media item's type moved out of `compile.ts` to `media-item-types.ts` for both.
- **`WrittenFiles`** writes, and knows what it wrote by what it is on disk. On a disk that takes `A.jpg` and `a.jpg` for one it renames the old one, as the name on disk is what the next apply reads.
- **`tidyHeld`** decides about each file that wasn't written, as the plan says, and removes the folders that leaves empty. The Finder's `.DS_Store` doesn't keep one.
- **`keysDeleted`** (`packages/data/src/repositories/keys-deleted.ts`) asks the changes which keys were deleted for good: those a change keeps as they stood, and those it moved to the recycle bin.

**Chosen on the way**

- **`left` says why** beside each file, as `unsaid` says what: it names nothing here, it can't be read, what it is of is in another file too, or the site's own file for it couldn't be read.
- **A page whoever asks may not open** keeps its file, and isn't named. `withheld` counts it as before.
- **A media item whose file can't be read from the store,** and that has moved, isn't written in its new place: that would be a sidecar with no file beside it, which stops the next apply.
- **A file written by hand** at the path of a page that was deleted goes too, where it has no `key`: it names that page, and nothing tells the two apart.

**The red run** showed 14 failures of 14. After each move, renaming and deletion the old file, folder and `.folder.ts` were still there, for pages, media and the Library, by `content export --all` too.

## Acceptance criteria

- [x] A test shows each fault first. — `tests/content-export-moved.test.ts`, committed failing.
- [x] `content export --all` after a page, a media item or a Library item was moved, renamed or deleted leaves one file for each that exists and none for one that doesn't, with those beneath it. — The first six tests there, against what a new folder is given; `media-language-content-files` for a media item's files in each language.
- [x] A file in the folder that the export didn't write, and that names no item of the site, is left alone and named in what the command says. — *a file that names nothing here, or that can’t be read, stays and is named*, and the last test for the command.
- [x] An export of part of the site removes no file outside that part. — *an export of one page looks in its own folder alone*.
- [x] The site's own export applies to it with `site apply` after each of those, changing nothing. — `oneEach`, after each.
- [x] No new `crombolo` command: it mends ones there are. No operation added, so nothing joins the pairs and sequences of `938`. — None of either.
- [x] Release notes. — *Content files and imports*.
