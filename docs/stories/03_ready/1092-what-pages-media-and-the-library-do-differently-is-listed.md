# 1092 — What pages, media and the Library do differently is listed

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As a developer, I want every difference between moving, ordering, binning and deleting a page, a media item and a Library item written down, so that it is known which are meant before they are made one.

## Context

Part 2 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md), accepted by the maintainer 2026-12-30. Moving, ordering, binning, restoring, deleting, copying and emptying the recycle bin are written three times: `packages/content/src/operations.ts` (2,461 lines), `media-operations.ts` (1,571) and `element-operations.ts` (763), each with its own type of event and its own function for the log entry. The database layer below them is shared already.

A fix lands in one and not the others. `1067` put what an item was moved from into all three events and all three log functions. `944`, `947`, `1014`, `1015` and `1017` are each something that reached pages and not media or the Library.

Some differences are meant: media moved by hand is not recorded under *Changes*, and the Library's folders are items of another kind. Nobody has read the three side by side, so the size of `1093` is a guess until this is done.

Not to be started before 0.117.0 is out.

## Acceptance criteria

- [ ] A table in `docs/` says, for moving, ordering, binning, restoring, deleting, deleting from the bin, emptying the bin and copying, what each of pages, media, Library items and Library folders does at each step: what it asks of the person, what it writes, the event it raises, its log entry, what is recorded under *Changes*, and what a workspace does with it.
- [ ] Each difference is marked as meant, with why and the story that decided it, or as an accident.
- [ ] Each accident that people can see is put to the maintainer or made a story of its own. Nothing in `packages/` changes in this story.
- [ ] The events that webhooks, extensions and the supported API name are listed, with those whose name and shape must stay.
- [ ] `1093` is given its size from the table, and its criteria are corrected to it.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a doc.
