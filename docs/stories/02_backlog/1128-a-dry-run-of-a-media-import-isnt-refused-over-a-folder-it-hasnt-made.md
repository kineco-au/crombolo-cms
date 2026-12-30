# 1128 — A dry run of a media import isn’t refused over a folder it hasn’t made

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1074

## Story

As a developer, I want `media import --dry-run` to say what the import would do, so that I'm not told something changed when nothing did.

## Context

Found on 2026-12-30 by a review of `1074` before it merged. Not tried: read from the code.

Two media types take `.jpg`, one allowed only at the top and the other only in folders. A dry run of a directory with `a.jpg` and `sub/b.jpg` refuses the second with “was changed or removed while the import ran”. In a dry run the folder isn't made, so both files have the same parent, and what `lastingMediaTypes` remembers (`packages/server/src/media-transfer.ts`) is kept by parent and extension alone. A real import is not affected.

## Acceptance criteria

- [ ] A test shows it first.
- [ ] A dry run says for each file the type a real import gives it, also for files in folders the import would make.
- [ ] A type really changed or removed while an import runs is still refused, naming it.
- [ ] No new `crombolo` command: it mends one there is. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes.
