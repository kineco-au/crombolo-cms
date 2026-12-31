# 1168 — A site that lacks a media file itself can still be copied

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** —

## Story

As a developer, I want `crombolo pull` to copy a site whose media library already has files missing, so that one old gap doesn't keep me from working on it.

## Context

Asked for on 2026-12-31 by people who host Crombolo, met on 0.116.0. A site had media items whose files weren't in its own store: its importer had recorded them as missing at the source. `crombolo pull --from <site> --to <folder> --yes` downloads the file, then says *The copy was refused. Nothing was changed.*, exits with 8, and gives a `missing-blob` finding for each.

**Checked against the code,** 2026-12-31, read and not run.

- **The refusal is as described.** A plain pull never allows a missing file (`allowMissingBlobs: media !== 'included'`, twice in `packages/cli/src/support/site-copy.ts`), and `check.ts` makes each a finding a person must answer.
- **The package says already which files the source lacked.** The first version of this doc had it that the export must learn to. A site that sends its media looks each file up in its store (`site-file.ts`), and `write.ts` marks each one it didn't find `included: false`. The reader keeps that (`load.ts`). So no format changes, and it works with older sources too.
- **A file lost on the way is caught elsewhere.** A file the package says it carries and doesn't have makes the package itself faulty (`load.ts`, *the manifest says this file is carried, and it is not*), before the check is reached.
- **`push` looks to meet the same refusal.** It sends the same package, and the receiving site makes the same check (`checkBundleContent`, in `remote.ts`) with nothing that allows a missing file. A receiving site on an earlier release goes on refusing.
- **The advice names a flag that isn't there.** `check.ts` says `--allow-missing-blobs`, and `crombolo media sync, once it lands`. `pull`, `push`, `start` and `site import` have no such flag. `start` and `site import` have `--allow-missing-media`.

## What it waits for

Nothing. If `1222` is in first, step 1 is to read `push` again, as it is then a change that is published.

## To decide

Nothing.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Tests that fail first,** with a source that lacks one file and holds another: pulled into an empty folder and into a folder with a site; pushed; imported from a file with `site import`; a package with a file taken out of it.
2. **`missingFile(blob, manifest, held)`** in `packages/transfer/src/check.ts`, pure, with a table of cases:

   | The package | The file | Answer |
   |---|---|---|
   | Has its media in it | Said not to be, and not in this store | A warning: the source hasn't it |
   | Has its media in it | Said not to be, and in this store | Nothing |
   | Was written without media, or names it by reference | Not in this store | Refused, as now |

   The first is a finding of the kind that needs no answer, with a code of its own, `missing-at-source`: *“Team photo” has no file on the site it came from, so it has none here.*
3. **The callers.** `site-copy.ts`, `bundle-install.ts` and the dry run in `remote.ts` need no new option: the check decides by the package. `pull`, `push` and `site import` list the warnings after the copy, up to ten and then how many more, and all of them with `-o json`.
4. **The advice** for a refusal is given by the command, not by the check: `--lazy-media` or `--media-info-only` for `pull`, `--allow-missing-media` for `start` and `site import`, and for `push` to put the file on the sending site. A guard test holds each command's advice to the flags it has.
5. **A receiving site on an earlier release** still refuses. `push` then says that the site needs this release, or to put the files back at the source.

**What may break.** Somebody who counts on the refusal to learn that files are missing. The warning says the same, and the exit code becomes 0.

## Acceptance criteria

- [ ] A site that lacks a media file is copied by `pull` and by `push`, and the command names each item whose file the source lacks, in words and with `-o json`.
- [ ] `site import` of a package whose source lacked a file does the same.
- [ ] A file the package says it carries and doesn't is refused, as now. So is one that a package without its media names, unless the flag is given.
- [ ] The copied item is there without its file, and `crombolo health` and the media library show it as they do at the source.
- [ ] No advice names a flag the command doesn't take, held by a test over every command that gives it.
- [ ] A pull from a source on 0.116.0 works.
- [ ] No format change, no migration, no new command and no operation added: `crombolo pull` and `push` do it. Nothing joins the pairs and sequences of `938`, whose sources lack no file.
- [ ] `docs/content-transfer.md` and the release notes say it.

## Design

None.

## Size

S, as it says.
