# 508 — The public package writes the new files

**Epic:** T — Types and templates · **Priority:** should · **Size:** M
**Depends on:** 496, 499, 502, 503, 504

## Story

As the author of a tool that writes a Crombolo site, I want the public package's writers
to produce the new files, so that what my tool makes still loads.

## Context

The Umbraco converter left this repository in 279 and writes through
`@crombolo/crombolo/transfer` (278). The subpath has a compatibility promise.

## What to build

- **The same exports write TypeScript,** in the new folders, and a scaffolded template is
  typed from its type.
- **A fixture of converter-shaped output** is kept here, so the writers cannot break it
  unnoticed.
- **What changes for a caller** is listed in the release notes.

## Not in this story

- The converter's own change, which is made where it lives.

## Acceptance criteria

- [ ] A site written through the public package loads on the new format.
- [ ] A template it scaffolds passes `types check`.
- [ ] The converter-shaped fixture is written and loaded in the suite.
- [ ] The API snapshot and the release notes show what changed.
