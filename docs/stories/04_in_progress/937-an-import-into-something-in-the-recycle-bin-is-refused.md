# 937 — An import into something in the recycle bin is refused

**Epic:** K — Moving content · **Priority:** should · **Size:** XS · **Release:** 0.116.0
**Depends on:** 930

## Story

As someone importing content, I want to be told before anything is written that the place I chose is in the recycle bin, so that nothing lands where nobody finds it.

## Context

Found while testing 930, 2026-12-27.

- An import told to go under a Library folder in the recycle bin (`site apply --under <key>`) made new folders in it that weren't in the bin themselves: no list showed them.
- With a new page, media or Library item in it the import stopped, *The parent is in the recycle bin*, but its check said nothing was in the way.
- By path the place wasn't found, without saying why.

## Acceptance criteria

- [x] The check names it as something that stops the import, for pages, media and the Library, by key and by path, also where the place is inside something in the recycle bin.
- [x] The same answer from `site apply` and `site import`, here and with `--profile`, into Main and into a workspace, from `start --bundle`, from the back office, and for an extension being installed. No answer to a finding gets round it.
- [x] It names the place only to someone who may open it.
- [x] A Library folder can't be made in one that is in the recycle bin, by an import, the API or an undo, and each says so.
- [x] The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

`tests/import-into-the-bin.test.ts` and `tests/import-into-the-bin-cli.test.ts` failed 16 of 18 before the change.

1. **The check** (`packages/transfer/src/check.ts`) adds `place-in-bin`, blocking, where `under` or an extension's root is in the recycle bin, read again as it runs. It is the bundle's finding, so no
   answer to an item reaches it.
2. **Before staging.** Staging doesn't wait for the check, so `installBundleContent`, its check and `start --bundle` refuse it before they stage anything; the first also before it backs up.
3. **By path.** `inBinAt` (`packages/data/src/node-ref.ts`) finds what a path named before it, or something above it, was deleted. Only for a path that names nothing now.
4. **Its name.** The finding is listed in Settings, Changes for everyone, so it holds no name. `mayOpen`, given by the command line, the remote API and the back office for whoever asks, adds it to their answer. An
   extension's install and a whole-site push name nothing.
5. **A folder in the bin.** `FolderRepository.create` throws `InvalidParentError`, as an item's does, so no caller can miss it. The API answers 400. An undo already refused it by name, before writing
   (`folderStands`), and a publish that files items in folders reads each one first.

`media import --under` refused a folder in the recycle bin already. No migration.
