# 1168 — A site that lacks a media file itself can still be copied

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** —

## Story

As a developer, I want `crombolo pull` to copy a site whose media library already has files missing, so that one old gap doesn't keep me from working on it.

## Context

Asked for on 2026-12-31 by people who host Crombolo, met on 0.116.0. A site had media items whose files weren't in its own store: its importer had recorded them as missing at the source. `crombolo pull --from <site> --to <folder> --yes` downloads the file, then says *The copy was refused. Nothing was changed.*, exits with 8, and gives a `missing-blob` finding for each.

Read in the code on 2026-12-31: a plain pull never allows a missing file (`allowMissingBlobs: media !== 'included'`, `packages/cli/src/support/site-copy.ts`; `'allow-missing-blobs': false`, `pull.ts`), and the finding tells people to use `--allow-missing-blobs` (`packages/transfer/src/check.ts`), which `pull` doesn't have.

## Plan

1. The export says which files the source itself lacks, by path. An older source doesn't say: there it is refused as now, with advice that works.
2. The check takes a file the source lacks as a warning that names the item. One the source has and the copy lost is refused as now.
3. The finding's advice names a flag the command at hand takes: `--lazy-media` or `--media-info-only` for `pull`, `--allow-missing-media` for `start` and `site import`.
4. The same for `push`, if it does the same: try it first.

**Tests,** failing first: a source missing one file and holding another, pulled into an empty folder and into one with a site; a file lost on the way; the same with `push`; the advice of each command against the flags it has.

## Acceptance criteria

- [ ] A site that lacks a media file is copied, and the command names each item whose file the source lacks, in words and with `-o json`.
- [ ] A file the source has and the copy hasn't is refused, as now.
- [ ] No advice names a flag the command doesn't take.
- [ ] No new command: `crombolo pull` and `push` do it. No operation added.
- [ ] Release notes.
