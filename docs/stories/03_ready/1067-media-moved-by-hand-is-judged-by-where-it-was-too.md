# 1067 — Media moved by hand is judged by where it was, too

**Epic:** D — Members and identity · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 908

## Story

As an administrator, I want someone limited to a folder to be given only what was theirs to open at the time, so that moving a file into their folder doesn't hand them what it was before.

## Context

Read in the code by the builder of `1041`, 2026-12-29, beside the fault of `908` it mended. Not tried.

*Pull* gives a person the pages, media and Library items edited since a time only where they may open each now and where it stood then (`908`). A media or Library item moved by hand from one folder to another in Main isn't recorded among the changes, so nothing says where it stood. It is judged by where it is now. One moved from a folder closed to them into theirs, and edited before or after, is then given.

That such a move isn't shown under *Changes* was settled in `1015` and stays so. The log's entry for the move can say what it was moved from, as it now says that something came out of the recycle bin.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Tried first, for media, Library items and Library folders.
- [ ] One moved by hand since the time asked for is judged by where it stood then as well. Where nothing says, as for a move made before this release, only someone who may open the whole of its kind is given it.
- [ ] What `leftOut` says of the move names no folder the person may not open.
- [ ] No operation is added, so nothing joins the pairs and sequences of 938.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
