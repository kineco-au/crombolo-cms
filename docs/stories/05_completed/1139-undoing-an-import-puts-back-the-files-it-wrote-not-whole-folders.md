# 1139 — Undoing an import puts back the files it wrote, not whole folders

**Epic:** K — Moving content · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who undoes an import, I want only what the import changed put back, so that templates, types and styles saved since aren't lost without a word.

## Context

Found on 2026-12-30 by a review of what 0.117.0 changed. Not tried then: read from the code. It was so in 0.116.0 too.

An import that carries one file of a section (types, components, styles, scripts, public files) keeps the whole folder as it was, and the undo swaps the whole folder back (`restoreSectionFiles`, `packages/server/src/bundle-sections.ts`). A template, type, form, workflow or stylesheet saved since goes back to before the import, and a file made since vanishes. Nothing is asked: `askOfRevert` asks only about the dictionary, which story 985 mended in just this way. The types are then synced with `forceRetireTypes`, so a type made since can be retired though items use it; and where that sync answers `skipped-older` or `refused`, the undo still counts as done, with files and database differing.

The same holds for removing an extension with its content, and for `revertCode`, which writes over `package.json`, `bun.lock` and code changed since.

What was taken out is kept in the run's `reverted/` folder, so it can be got back by someone who notices.

## Plan

**In the code today** (read and not run)

- `swapStaged` moves whole sections into `previous/`; `restoreSectionFiles` moves them back. An extension's files and code are kept one by one, but written back over whatever is there.
- `syncReverted` retires any type without a file, in use or not. Its answer, `refused` or `skipped-older`, is only printed.
- `--resolve` with `--profile` is dropped: `remote.ts` takes `force` alone.
- After `1120` an import lands in a workspace and its undo is a change's, file by file. This is then for a new site's first content, extensions, code, and imports from before the upgrade.

**What is changed, in order**

1. **What was written.** `swap.json`, `files.json` and the code's record keep, for each file, its hash before and as the import left it; an undo adds the hash it left.
2. **`askOfRevert`** compares each file with that. Unchanged: put back, or removed where the import made it. Changed since: a finding each. Any other file is left alone.
3. **The question,** `file-changed-since`:
   - `"components/blog/template.tsx" was changed since the import; reverting puts back the one from before it`
   - `"components/blog/card.tsx" came with the import and was changed since; reverting removes it`
   - `"stylesheets/site.css" was deleted since the import; reverting puts it back`
4. **Its answers,** by the file's path in the site: `--resolve <path>=skip` leaves it as it is now, `--resolve <path>=discard` puts back what was there before the import. `--resolve-all` answers every one. The path ends at the last `=`. `package.json` and `bun.lock` are one question, under `package.json`.
5. **Hosted.** The request takes `resolutions` and `resolveAll` too; `force` discards, as for words.
6. **Types.** `definitionsReverted` makes its copy by the same rules, always, and the sync is tried on it first; what stops it is a blocking finding. Only types whose file the undo removes are retired. One with items the undo doesn't take keeps its file, and is named.
7. A sync that still refuses leaves the undo unfinished, as one cut short (`1064`).
8. **Removing an extension** asks nothing: it keeps what was changed since and names it, as with words.

**An import from before the upgrade** has no hashes. What it left is read from its change, where that lists the file. For others the question says that the run doesn't tell whether it was changed since. Removing an extension takes those, as now.

**Tests,** failing first: `tests/undo-import-files.test.ts`, `undo-import-files-cli.test.ts`, and code in the tests of `957`. A saved file joins the mixed pairs and sequences, once `1082`'s first step has them undo files. Both databases.

**Shares** `revert-import.ts` with `1140` (after this), and with `1099`, which goes after both.

**Size:** L, not M.

## Acceptance criteria

- [x] A test shows each first: a file saved since, a file made since, a type made since and in use, and code changed since.
- [x] An undo puts back the files its run wrote and removes those it made, and leaves every other file in the folder alone.
- [x] A file the run wrote that was changed again since is asked about, by name, as changed words are (story 985): keep it, or put the earlier one back.
- [x] A type made since is never retired by an undo.
- [x] Where the types can't be brought in line at the end, the undo says so and doesn't count as done.
- [x] Removing an extension with its content, and undoing a code install, go by the same rules.
- [x] `crombolo site revert` asks and answers the same from the command line, with `--resolve`. No operation added: the undo of an import is in the pairs and sequences of `938`, and a file saved between import and undo joins them with `1082`, which has them undo files.
- [x] `docs/content-transfer.md`, and release notes.

## Implementation

- **Shown first.** All nine cases of `tests/undo-import-files.test.ts` fail on the code from before: a file saved since goes back, one made since is lost, a changed one and changed code go without a question, the types' version goes back under a type made since, and a sync refused at the end counts as done.
- **`written.json`** in the run's folder holds the hashes, for the site's folders and its code, in place of adding them to `swap.json`, `files.json` and `code.json`. One file is written as the import begins to move files, and again by each undo.
- **The decisions** are `filesDecided`, `filesTold` and `filesOfOldRun`, with no site: `written-files.ts` and `bundle-sections.ts`. `tests/undo-import-decisions.test.ts` tries the first two by cases.
- **`revert-files.ts`** reads what they go by, and keeps the files of types that are in use. It looks twice: as the undo asks, and once its content is back.
- **The undo asks the types first,** always where a definition goes, and `types-not-taken` stops it.
- **`site revert`** splits an answer at its last `=`. The hosted request takes `resolutions` and `resolveAll`; an answer it doesn't know is a 400.

**Differs from the plan**

- `schema/schema.ts` isn't asked about where only its version was raised since. Every save of a type does that, so each undo would have asked.
- `--resolve <path>=skip` for a file that wasn't asked about keeps it too: that is the way out where a type made since needs it.
- An undo that 0.117.0 began, and that had begun to move folders, is finished by moving them.

**Pairs and sequences.** A saved file doesn't join them yet: they undo no files until `1082`'s first step is in. No operation is added.

**Tests.** `undo-import-files`, `undo-import-files-cli` (in a folder and hosted) and `revert-cut-short` on SQLite and Postgres. `revert-cut-short` made its run's folder by hand, and now says in it what the code was.
