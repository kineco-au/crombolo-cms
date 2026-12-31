# 1259 — A change holds the files of a site’s code that aren’t text

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1220, 1221

## Story

As someone who deploys a site with an extension kept in its `bundles/` folder, I want that package to travel in the change with the code that asks for it, so that the deploy installs it and undoing it takes it away.

## Context

The maintainer decided on 2026-12-31 that a change holds all of a site's code (`1220`, decision 1), and that files that aren't text wait for `1221`. `1221` holds what is in `public/` alone, so these are still left out.

**What happens now,** tried on `1220`'s branch: `crombolo site deploy` of a site whose `package.json` names a new `file:bundles/x.tgz` publishes nothing. The packages are tried before the publish and the file isn't there. In 0.117.0 that deploy worked, and it is the way `crombolo site deploy --help` describes: install the extension, commit, deploy. Any other such file is named as left out by an import, and written beside its change by a deploy, so an undo doesn't take it back.

## Plan

An outline from reading `1221`'s code. Built so, but for what "Implementation" says.

1. **One way, not two.** Such a file is held as a public file is: a line that names its SHA-256 and size, its bytes in `public_blob` and the media store, kept for good once published, under the one limit of 8 GB (`CROMBOLO_REMOTE_MAX_UPLOAD_GB`). It is sent by the same routes: `changes/files/{sha256}` and `changes/files/lacking`.
2. **How it is told apart.** A public file is known by its folder. One under `site/` is held as bytes where it isn't text, so the text it is held by says which it is. A text file that happens to read as such a line is to be refused or held as bytes, never mistaken for one.
3. **The trial and the install** have the bytes in place before `bun install` is run.
4. **No migration, as far as reading shows:** what is still named is worked out from the kept texts.

## Acceptance criteria

- [x] A deploy of a site whose `package.json` names a new `file:bundles/x.tgz` publishes, installs it and says a restart is needed; undoing it takes the file away and installs what was there before. (`site-deploy-packages-cli`)
- [x] An import stages an added and a replaced file of the site's code that isn't text, and names none as left out. One its package lacks stays, as the rest of the site's code does. (`code-that-isnt-text`)
- [x] A package replaced in `bundles/` under the same name is tried with its new bytes. (`packages-tried`; one its lockfile wasn't made with is refused)
- [x] A file that is text in one change and not in the next, and the other way about, is published and undone. (`code-that-isnt-text`)
- [x] A text file that reads as a line naming bytes is never taken for one. (`code-that-isnt-text`)
- [x] It travels: `workspace push`, `workspace pull` and a change file bring the bytes, checked by their hash, and those the other site has aren't sent again. The change is in the format of one with a public file, so a site on 0.117.x is told to upgrade. (`public-files-cli` for push, `public-files-moved` for the format, the hashes and a change file; a pull runs what a push does, and 0.117 is told by `1221`'s capability)
- [x] A server stopped halfway has the file put in place by the next. A server started on a folder with older files records nothing as taken away (`1245`). (`code-that-isnt-text`: put in place from the kept bytes, and none is on the site's list of files, so none is recorded as gone)
- [x] Two workspaces that replace one such file: the second is asked which to keep. (`code-that-isnt-text`, `operation-pairs-public`)
- [x] Who may put one in a workspace and publish it is as for the site's other code, with a test. (`code-that-isnt-text`)
- [x] `crombolo` adds, replaces and removes one in a workspace. (`public-files-cli`)
- [x] A deploy writes no file of the site's code beside its change. (`site-deploy-packages-cli`: nothing is written beside the change)
- [x] The pairs and sequences of `938` publish and undo a change with such a file, or the story says why not. (`operation-pairs-public`; for the sequences, below)
- [x] `docs/workspaces.md`, `docs/content-transfer.md`, `docs/remote-protocol.md` and the release notes say it. (`docs/architecture.md` and `docs/testing.md` too)

## Implementation

- **Test first.** `site-deploy-packages-cli`, "kept in the site as files are in the change, and its undo takes them away", failed on `1220`'s code as described above: the file was named as not staged, the install couldn't find it, and nothing was published.
- **Held as a public file is.** `heldAsBytes` (`packages/core/src/public-file.ts`) says of a file and its text whether it stands for bytes: any in `public/`, and one under `site/` whose text is the line that names them. `saidOfCode` (`held-code.ts`) reads a file so. The store, the routes `changes/files/…`, the limit and what is kept for good are `1221`'s. No migration.
- **A text that reads as such a line** is held by its own bytes, wherever it is read from disk or sent as a file, and refused where it is sent as text. So is any file over 64 MB.
- **Never joined by line.** Two sides of which one is bytes are a conflict, answered with a side.
- **The trial** (`package-trial.ts`) puts what `package.json` names, as the publish leaves it, beside the packages it tries. A package kept in the site and replaced without its lockfile is tried too. Bun installs the copy it has by the lockfile's SHA-512 and doesn't look at the file, so the two are compared (`lockedAs`) and one that differs is refused.
- **From the command line,** `workspace code set` and `workspace code remove`, for any file of the site's code: there was no command for text either.
- **`lacking`** finds a file by what the site keeps, and in `public/`. One that is only in the receiving site's own folder is sent, once.
- **938.** `operation-pairs-public` does every two of adding, replacing and removing one, in one workspace, one after another and side by side. The random sequences have public files alone: both kinds go through the same functions, and code in them would have every publish say that a restart is needed.
- **Ran** on SQLite and Postgres: the files named above, with `packages-installed`, `prepared-files`, `started-on-older-files`, `journal` and `operation-sequences`.
