# 1284 — What is saved to a site's files while an import runs is kept

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1097, 1290, 1322, 1295 (for the refusal in step 5 alone)

Holds `1294`, “Finishing an import keeps what was published since”.

## Story

As someone who runs a site, I want what people save or publish to be kept while an import runs, and until one that was cut short is finished, so that nothing they made is gone without a word.

## Context

An import copies each folder the bundle carries (`stageSections`, `packages/server/src/bundle-sections.ts`) and lays the bundle's files over the copy. It commits its content, and then puts the copy in the folder's place (`swapStaged`). What is saved to the folder after it was copied is not in the copy, so the swap takes it away. Nobody is told.

There are two such times:

- **While the import runs.** The copy is made before it takes `Schema` and before its media files are put in the store, which can take minutes.
- **After it was cut short** (from `1294`). Where its server stops between the content and the files, or loses its lock there (`1290`), a server with its folder finishes it within a minute or as it starts. Nothing makes a publish or a save wait meanwhile.

**Tried, the first,** on SQLite, with a bundle that carries `schema/schema.ts` and files of `components/`. Swedish was added in the back office once the folders were copied and before the import's transaction. It answered 201, and the language was in the database and in `schema/languages.ts`.
After the import, which reported no problem, the database still had Swedish and the file was gone. The import and the save were in one server: it needs no second process.
A type saved at the same moment was not lost. It raises the version of the site's definitions, so the import was refused as older.

**In 0.117.1 too,** tried the same way on its tag, on SQLite. There a new file put in `components/` by hand at that moment, which the bundle doesn't have, was gone as well. By reading, releases since 0.110.0 at the latest copy and swap in this way.

**By reading, not tried:**

- the first on Postgres, as the copy is made outside every lock there too
- a component, stylesheet, script or public file saved in the back office, where the bundle carries its folder
- the second, in any release. It needs an import that is noted and finished later, which `952` brought in 0.117.0 at the latest

**Getting a file back, tried on 0.117.1's tag, on SQLite:** the swap moves the old folder to `.crombolo/transfer/<run>/previous/<folder>` first, and both files were in it. Copied back, and with `crombolo types sync` run after, the language was in its file and in the database again. Before the copying, `types sync` said the site was up to date.

## Plan

1. **The import notes what each file was as it copied it,** by its hash, in its own folder, with the plan it leaves for whoever finishes it (`importing.json`). In memory it would be gone with its server.
2. **Before its content goes in,** in its transaction and under `Schema`, it compares the folders with that. Where they differ it makes its copies again, by the rule below, before it syncs from them. So the database takes in the definitions that are to be in the files. Folders that never stop changing refuse it after five tries, with nothing changed.
3. **At the swap,** whichever server does it, it goes file by file. The decision is a function of three texts, in a file of its own and tried with a table of cases:

   | Since the import copied it | A merge | A whole replace |
   | --- | --- | --- |
   | Not changed | the import's | the import's, or gone |
   | Changed, or added | stays as it is now | the same |
   | Deleted | stays deleted | the same |
4. **What stayed is said,** in the log and on the import's change, as an undo says what it left.

Taking `Schema` before the copy instead was weighed. The lock would be held while media files are put in the store, so every save of a definition or a file and every publish would wait minutes or give up. It keeps no other process out on SQLite (`docs/data-model.md`, “Dialect strategy”), and does nothing for an import finished later.

5. **An unfinished import is finished first.** By reading: between its content and its files the import's types are in the database and not in the files. A publish or a save of a type works from the files, so it would take the import's types for removed or changed back, and comparing files at the swap comes too late for that.
   So a publish, a save of a definition and a sync finish such an import before they read any file, under `Schema`, where its folder is here.

   **Where it can't be finished from here** they are to be refused, as they are for a change of Main that waits (`filesWaiting`, `1097`). Some hosts run an import in a container of its own, whose site folder is gone with it, `.crombolo/transfer` too: only `components/`, `css/`, `scripts/` and `public/` are shared, and the schema and media are in a store.
   No server could finish such an import. `1295` and `1322` decided the two ways out: importing the same package again, and undoing the import. So the refusal names both, and holds back only what would change the definitions.

**`previous/` stays.** Undoing an import reads the site's old files from it (`swapFolders` and `swapBack` in `packages/server/src/bundle-sections.ts`; `docs/bundles.md`, “Undoing one”), so an import could not be undone with its files once it was cleared. Nothing is removed by this story.

**Size L:** the table of cases, the import noted in its folder, and the tests of both times.

## Acceptance criteria

While it runs, on SQLite and Postgres, with no timing (at the point `import:staged`):

- [x] A language added meanwhile is in the database and in `schema/languages.ts` afterwards. The failing test first.
- [x] So is a file of `components/` that the bundle doesn't have, with its text.
- [x] Folders that never stop changing refuse the import, with no content, file or media file of it left.

Cut short, and finished later:

- [x] An import stopped after its content committed, and a page type or a template saved or published before it is finished: the later one is there afterwards, in the files and in the database, and so are the import's own types.
- [x] The same where the import lost its lock and its server went on (`1290`).
- [x] A publish, a type saved and a sync, each while an import is unfinished and its folder is here: the import is finished first, and its types stay.
- [x] Each where its folder isn't here: refused, with the two ways out that `1295` decided, and never a site that can't be published to with no way out.
- [x] An import noted by an earlier release, with nothing to compare with, is finished as that release would have.
- [x] One stopped after it made its copies again is finished, or taken back whole.

Both:

- [x] A file added since stays, and one deleted since stays deleted. One changed since stays as it was changed, though the bundle has it.
- [x] A file not changed since is the import's, for a merge and for a whole replace.
- [x] What stayed is named in the log and on the import's change, and `crombolo changes <id>` names it. No new command.
- [x] Undoing the import afterwards leaves what was changed since, as it does today.
- [x] `docs/content-transfer.md`, “Cut short”, says what is kept. A release note, with what was wrong and in which releases.

## Implementation

Shown by `tests/import-keeps-what-was-saved.test.ts`. The language's test failed first: its row was there and its file gone.

- **Which text a file has afterwards** is `sinceCopied` (`since-copied.ts`), a function of three hashes. `settleStaged` and `settleDefinitions` (`bundle-sections.ts`) use it, before the content goes in and at the swap.
- **Published before the finish,** a template, a component, a stylesheet, a script and a public file each stay, with the import's folder here or on another server (“a file published meanwhile stays”). The site's own code doesn't: that is a known fault of 0.118.0, and `1350`'s.
- **Whether the files may be read while an import is unfinished** is `beforeFilesRead` (`import-first.ts`). `wholeFolders` (`import-finish.ts`, with `1322`) asks it and is the one way an earlier import is finished.
- **The import's note holds the state its definitions replaced** (`definitionsOut`, `import-notes.ts`) until its files are in. So a server that has moved on to the import's version can tell that its files are the earlier ones, and importing again, undoing and finishing aren't refused there.
- **An undo of an import whose types never got to the files** takes them out of the database, in `filesAndWordsBack`. Before that, both ways out of `1295` left such a server refusing every change of a type.
- **A type that something made since uses** refuses the undo, `--force` or not, and names it (`type-used-since`, `type-used-since.ts`). Going on without would leave the type in the database alone, and the server held back.
- **A page of the import that the undo is told to leave** keeps its type, and the answer says so (`typesKept`). Importing the package again is then the way out, on a server that has moved on too (`beforeLeftOut`).
- **A workspace's types built from Main's files meanwhile** lack the import's. Where that makes it refuse, it says why and no longer that the type can't be removed.

**Approved by the maintainer, 2027-01-01,** in these words:

- *Nothing was imported: the site’s files are being changed right now. Try again in a moment.*
- *Nothing was changed: the files of the import <run> are still being put in place. Try again in a moment.*
- *Nothing was changed: the import <run> was cut short, and its files aren’t on this server. Import the same package again, or revert the import.*
- *Can’t be reverted: "Since" uses the type "Brought", which came with this import. Delete "Since" and try the revert again.* Where several use it: *"A", "B", "C" and 2 more use the type … Delete them and try the revert again.*

- *Changed while the import <run> wasn’t finished, and left as they are: <files>.*
- *The type "Brought" was kept, as "Edited" uses it, but its file is missing. Import the same package again to put it back.* Where several use it: *as "A", "B" and "C" use it*.

The second and third begin *Nothing was published:* for a publish. All six are decided.

`1350` (0.119.0) follows: it makes the imports still written straight into Main all or nothing, and then takes this code out.

### Limits

- The dashboard's page of a change doesn't show what stayed. `crombolo changes <id>`, the answer and the log do.
- An import noted by an earlier release has no hashes to compare with: what is finished of it goes in as it was staged.
