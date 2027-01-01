# 1314 — No file is read or written in the store while a transaction is open

**Epic:** I — Hardening · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who uses a site while another person uploads a large file, I want my pages to open and my work to be saved, so that one slow file doesn't stop the site.

## Why it is a must

On SQLite a transaction has the connection alone since story 1263, which is new in 0.118.0. A save that places an upload copies the file while its transaction is open. So everyone else on the site waits for as long as the copy takes, readers too, and is answered busy after 15 seconds. `crombolo media import` to a hosted site may bring a file of 8 GB that way. In 0.117.1 the others went on: this release would bring the fault.

On Postgres a transaction that runs no statement for 60 seconds is ended (story 559), and what it wrote is undone. Work whose files take longer than that could be undone each time it is tried.

Tried on Postgres with a store that takes 5 seconds for each call, before the change: an import with eight media files into a workspace that is there was refused after 60 seconds, and again when tried again. Nothing of it was lost, and it can't go in while its files take so long. Three of its files stayed held for the workspace, named by nothing. Into a new workspace it went in, in 80 seconds.

The same on SQLite, before the change: both went in, in 80 seconds each, and for all that time everybody else on the site was answered busy after 15 seconds. Into a new workspace nobody was kept waiting.

By the code 0.117.1 has 1, 2, 3 and 6 of the list below. Tried on it, on Postgres with the same store and 16 files:

- Into a new workspace the import was staged, in 160 seconds.
- The same package staged into that workspace again was refused after 90 seconds, and again when tried again. The workspace was as before: no row of its content differed, and it held the same 16 files. A package that brings other files was not tried there, and may leave some of them held, as the three above.

With the change, and the same store with eight files, it goes in:

| | Into a workspace that is there | Into a new one |
| --- | --- | --- |
| Postgres | 40 seconds, twice | 80 seconds |
| SQLite | 40 seconds, twice | 80 seconds |

## What waits

Found with a probe that recorded every call of the store, request, started process and call of an extension made inside an open transaction, over 36 test files of publishing, undoing, staging, importing, releases, media and extensions, on SQLite; and by reading where that is said.

1. **Staging into a workspace that is there already.** `stageAgain` (`packages/server/src/staging-again.ts`) lists the workspace's files, then reads and writes each that came. `stageInto` (`change-transfer.ts`) does the same, and so does an exchange between linked workspaces (both by reading). It holds the locks of definitions, media and content. Staging into a new workspace mostly has no transaction.
2. **Saving an item with an upload.** `place` (`media-files.ts`), called as the values are written, reads the upload, lists a folder, copies the file to this server's disk and writes it to the store. It holds the lock of the item's tree.
3. **Undoing a change that deleted media.** The files are copied back before the transaction. Each is looked up again inside it, with two reads a file, one file after another (`changes-api.ts`).
4. **A publish** lists the media store once for each workspace (`noteToPutLive`).
5. **A save of definitions that are kept in a store** lists that store once, to learn that it answers (`adapters/schema-files.ts`; by reading, and not released yet).
6. **Staging a source again into a workspace** also clears the files held for workspaces that are gone, for each of its changes. That lists the store, inside its transaction. Found later, by the check on every test (`import-again`, `site-staging-again`).

Nothing of webhooks, mail, search services, git, started processes or calls of an extension was seen.

**Since:** the limit of 60 seconds, 0.98.0; 1, 0.113.0 and 0.115.0; 6, 0.113.0; 2, before 0.98.0; 3, 0.117.0.

## What is built

Each is read, decide, write: the decision is a function of what was read, in a file of its own, with a table of cases.

- **An upload.** Only the values as they are written say which uploads a save needs. So the save runs up to there, is undone, and lets go of its lock. The uploads are then copied with no lock held, and the save runs again from its start (`packages/data/src/beforehand.ts`).
  - What the second run decides comes from what it reads then: whether the person may do it there, whether the place is still there and takes the item, and what the fields ask.
  - It runs four times at most. It asks for a copy again only where what it reads has changed, as when the type was published meanwhile. After the fourth it is answered as busy, as where somebody else is changing the same content.
  - A save that is refused before the copy copies nothing. One that isn't made after it takes the copies out again, unless something saved names them, and the upload can be sent again.
  - A page's uploaded file was kept under its version's number, which isn't known yet. It gets a random number of 52 bits in its place, beside the item's own random key, so two don't meet. It stays a number, as a site of an earlier release finds the files of a change it is sent by that shape. Nothing reads the number.
  - A server stopped between the copy and the commit leaves the file. A media file's is taken out at the next start or within the hour, as today. A page's goes with the hourly clean-up, as today, which runs only where version clean-up is on.
  - **Left to story 1315:** where version clean-up is off, a page's file that nothing names stays, and nobody can find it. That is so after such a stop, and after a refused save inside somebody else's transaction. 1315 removes it whatever that setting says, in 0.119.0. Until then one is left as in the releases before.
- **A staging's files** are held under its locks of definitions and media, before its transaction (`StagingFiles`, `packages/server/src/staged-media.ts`). A page can be saved in a workspace meanwhile. Media can't, and a publish waits, as before. What the change names is known before the staging begins, so nothing is run twice. What the staging comes not to need goes again, and one that fails leaves the files as they were.
  - A workspace that the staging opens has its key made beforehand, as its files are held under it.
  - One that takes another's place does so before the transaction and is put back where the staging fails. Where a source is staged again it does so after the commit, as before.
  - **A server stopped after a file has taken another's place, before the commit:** the workspace keeps what its items were, and holds the new file in the old one's place. That is so today and stays so. Staging the same again puts it right, as nothing of it counts as staged yet. Where nobody does, publishing the workspace puts the new file live, and nothing says so. Story 1318 mends that.
  - The locks are kept for two minutes at most, as today: a staging whose files take longer than that is refused and leaves nothing.
  - Files held for workspaces that are gone are cleared once the staging has committed.
- **An undo's second look** is taken under the undo's locks, before its transaction opens.
  - Since 1119 most undos are a change to publish. That publish put the files of what goes back in the recycle bin back inside its transaction, and asked the store for each file it might need. Both are done under its locks before its transaction now (`askOfBinned`, `packages/server/src/undo-bin.ts`).
- **A publish** lists the store under its locks, before its transaction opens. **A save of definitions** asks its store before its own.

An extension's own transaction is held open from the extension's process, so it waits on whatever the extension does. That is by design, and the docs say so where an extension's transactions are described.

## Acceptance criteria

- [x] With a store made slow, a save with an upload on SQLite leaves another request answered meanwhile: a page read, and a save of another page. It fails today.
- [x] The same for a file of `crombolo media import` to a hosted site, and for an upload on a page and on a Library item.
- [x] The same for a staging into a workspace that is there (`crombolo workspace push`, `crombolo changes stage`, an import into it), and for the undo of a change that deleted media (`crombolo revert`).
- [x] On Postgres each of them, with files that take longer than 60 seconds in all, goes through. Those that are undone today are shown first.
- [x] A save that is refused or fails leaves no file in the store that nothing names, and the upload can be used again. A server stopped between the two leaves one that is cleared as such files are today.
- [x] What has changed while a file was copied is seen: a place that is gone, and a right the person no longer has there, refuse the save.
- [x] A save runs four times at most, and is then answered as busy.
- [x] Nothing reads the number in the address of a page's uploaded file, two files of one item don't meet, and files stored before keep their address.
- [x] A staging that fails leaves the workspace's files as they were, also where one of them was to be replaced.
- [x] An undo whose files changed between its two looks does what it does today.
- [x] A publish and a save of definitions make no call of a store inside a transaction.
- [x] What decides each is a function of what was read, with a table of cases.
- [x] The docs say what an extension's own transaction holds up while it is open.
- [x] No command is added. `crombolo media import` and the commands that save an item with a file go the same way.
- [x] SQLite and Postgres.
- [x] A test fails where a store is asked inside an open transaction. It names the call and who opened the transaction, and lists what story 1315 has still to mend.

**Shown by,** on SQLite and Postgres:

- **Others are answered meanwhile:** `tests/store-outside-transactions.test.ts` for a media item, a page and a Library item, which is also how `crombolo media import` saves each file on a hosted site (`tests/media-import-hosted.test.ts`); `tests/site-staging-again.test.ts` for a staging; `tests/media-deleted-for-good.test.ts` for an undo, whose files are put back with no transaction open.
- **Over 60 seconds on Postgres,** tried once by hand with a store that waits: a save on a media item, a page and a Library item (65 seconds each, a list read and a folder made meanwhile), the undo of deleted media (65 seconds, before 1119 made it a change to publish), and the stagings above. Only the staging was shown to be undone before the change; the saves and the undo were not tried that long without it.
- **Nothing left behind, and what changed meanwhile:** `tests/store-outside-transactions.test.ts`, `tests/type-refused-whole.test.ts`, `tests/server-stopped-halfway.test.ts`.
- **A staging that fails:** `tests/staging-files.test.ts`, `tests/site-staging-again.test.ts`.
- **A store asked inside a transaction** fails any test (`tests/store-in-transaction.test.ts`, `docs/testing.md`). It names the call and who opened the transaction. The two left to story 1315 are listed there.
- **An extension's own transaction:** `docs/extensions.md`.
