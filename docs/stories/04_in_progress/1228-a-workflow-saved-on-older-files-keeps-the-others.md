# 1228 — A workflow saved on a site running older files keeps the others

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1224

## Story

As somebody who runs a site whose pages need approval, I want saving one workflow in Settings to leave the others as they are, so that no page goes live without its approval because the site was deployed with older files.

## Context

Found 2026-12-31 while building `1224`, by reading the code. A site in production starts on files from before a workflow was changed in Settings, and goes by Settings. The next save of any workflow in Settings read them all from the files again. So a workflow made in Settings that the files lack was removed from the site, and what waited under it was withdrawn: its pages could go live with no approval. One changed in Settings went back to what the files say, and one deleted there came back.

## Plan

- Before a workflow is saved, deleted, or turned on or off, a site known to run on older files has its workflow files brought level with Settings. Then the save changes the one it names.
- Only files known to be the older ones are written over: their hash is the one `1224` kept. A file changed by hand is never one of them.
- A workflow's *Source* shows what Settings has, not the older file.

## Acceptance criteria

- [ ] On older files, another workflow saved in Settings leaves one made, changed or deleted there as it is, and what waits under it still waits.
- [ ] One the files lack can be turned off, deleted and saved as its source there.
- [ ] The site starts again afterwards on its own files, and on the older files deployed again.
- [ ] A workflow's file changed by hand isn't written over.
- [ ] The tests fail before the change and pass after, on SQLite and Postgres.
- [ ] A `crombolo` command for each operation, or why none; its place in the pairs of `938`, or why none.
- [ ] Release notes, and `docs/workflows.md`.
