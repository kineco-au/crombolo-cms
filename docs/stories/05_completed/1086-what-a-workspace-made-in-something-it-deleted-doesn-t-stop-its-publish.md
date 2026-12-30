# 1086 — What a workspace made in something it deleted doesn't stop its publish

**Epic:** D — Members and identity · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1054

## Story

As an editor, I want to publish a workspace in which I deleted something with what I had made in it, so that I'm not asked to move an item I can't see.

## Context

Found by the random sequences, seed 866891340, 2026-12-29.

A page or media item made in a workspace, in something the workspace then deletes, goes with it: it is no longer shown there. Where Main had moved that something to its recycle bin, the publish was refused, saying the item made is under what is in the bin and is to be moved somewhere else first.

## Acceptance criteria

- [x] A test shows each fault first, committed failing. — The kept sequences.
- [x] Such a workspace is published, whether Main binned it before the workspace took it out or after the workspace deleted it. — *out of the bin, made in, and deleted there* and *made in what is deleted there, which Main bins*, for pages and media.
- [x] What was made in something Main binned and the workspace didn't delete is still asked about. — The check is as it was for those.
- [x] No operation is added; the sequences are kept by name.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

`sharedNoLongerFits` (`packages/content/src/workspace-merge-run.ts`) passes over what is made in something the workspace deletes. One that the workspace only binned, before Main did, is still refused: it is in the workspace's recycle bin, where it can be moved or deleted.
