# 731 — A copy of a site holds the changes its source holds

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 383

## Story

As a developer who started a local site with `crombolo pull --from`, I want it to know which of the
source's changes it already has, so that a later `workspace pull --from` brings only what was
merged there since.

## Context

Asked by another session, 2026-12-22. Read from the code, not yet run:

- A site holds a change when it applied it (`applied_change`) or made it
  (`content_transfer_run`): `ChangeRepository.held`.
- A site export carries neither table. A whole-site copy is recorded as one change of its own, the
  import's, known by its bundle's id.
- So `crombolo workspace pull --from <source>` on a fresh copy finds none of the source's changes
  held and offers them all, the newest 500. One whose result the copy already has is staged as
  nothing (story `459`). An older change to something changed again since is not, and stops the
  pull as a conflict.
- The other direction is sound: a workspace made on the copy pushes back three ways, since its
  change carries each item's before and after.

## Decisions

Open, to be asked before building:

1. **How the copy learns them:** the export lists the keys of the changes its site holds, and the
   import records them as held (proposed); or a command that marks every change the source holds
   now as held here.
2. **A copy made before this:** a command brings it level, `crombolo changes level --from <site>`
   (proposed, name to be confirmed), refusing where the two sites differ.
3. **An anonymised copy:** it holds the source's changes too (proposed): the keys say nothing of
   the content.

## Acceptance criteria

- [ ] A test first shows what a fresh copy does today with `workspace pull --from`, and the story's
      context is corrected to it.
- [ ] After `crombolo pull --from <site>`, into an empty folder or over a site, the copy holds every
      change the source held when it was taken.
- [ ] `crombolo workspace pull --from <site>` on the copy then brings only what was merged there
      since, and says "Nothing to bring" when there is none.
- [ ] A site file imported another way (`crombolo import`, a sealed file) holds them too.
- [ ] A file made by an earlier release is taken as today, and the answer says its changes are not
      known.
- [ ] Per decision 2, a copy made before this is brought level by a command.
- [ ] A workspace made on the copy pushes back to the source and merges three ways there, and a
      test holds it.
- [ ] Tests on SQLite and Postgres between two real sites.
- [ ] `docs/changes.md` ("Between sites"), `docs/content-transfer.md`, the CLI reference and the
      release notes.
