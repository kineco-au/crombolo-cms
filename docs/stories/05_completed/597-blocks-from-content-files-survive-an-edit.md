# 597 — Blocks from content files survive an edit

**Epic:** C — The backoffice, end to end · **Priority:** must · **Size:** S
**Depends on:** 456

## Story

As an editor, I want a page whose blocks came from content files to keep them when I edit
it, so that publishing a change to one block does not empty the page.

## Context

Found 2026-12-15 on the demo site, whose English home page was blank.

- A block value's `expose` names the languages each block shows in. Content files write
  none, and a value without one shows everywhere (story `456`).
- Umbraco's editor takes a missing `expose` to be an empty one and saves that, and an empty
  one hides every block. Since 0.85.0 such a page goes blank, in the language edited.
- Nothing in the back office hides a block everywhere on purpose: the editor's function for
  it (`removeCurrentExpose`) is never called.

## Decisions

Taken 2026-12-15:

1. **A block that nothing names, with no text in a language of its own, shows everywhere.**
   Pages already blanked come back on upgrade. Listing them for someone to confirm was the
   first idea, dropped once nothing was found that could hide them on purpose.
2. **The server fills in `expose` for the editor,** rather than the importer writing it or
   the fork working it out: one place, for pages, media, Library items and blueprints.

## Acceptance criteria

- [x] A page with blocks from content files, edited in the back office and published, shows
      all its blocks.
- [x] A page already blanked shows its blocks after the upgrade, without being saved.
- [x] Saving one language writes no version of another, though the editor sends it filled in.
- [x] A block hidden from one language stays hidden there.
- [x] Restoring a language from the history, and `crombolo content block`, keep where the
      other blocks show.
- [x] Unit tests on SQLite and Postgres, and a browser test of the edit.
