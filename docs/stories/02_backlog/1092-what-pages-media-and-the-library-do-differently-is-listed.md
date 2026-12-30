# 1092 — What pages, media and the Library do differently is listed

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1119

## Story

As a developer, I want every difference between moving, ordering, binning and deleting a page, a media item and a Library item written down, so that it is known which are meant before they are made one.

## Context

Part 2 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md), accepted by the maintainer 2026-12-30. Moving, ordering, binning, restoring, deleting, copying and emptying the recycle bin are written three times: `packages/content/src/operations.ts` (2,461 lines), `media-operations.ts` (1,571) and `element-operations.ts` (763), each with its own type of event and its own function for the log entry. The database layer below them is shared already.

A fix lands in one and not the others. `1067` put what an item was moved from into all three events and all three log functions. `944`, `947`, `1014`, `1015` and `1017` are each something that reached pages and not media or the Library.

Some differences are meant: media moved by hand is not recorded under *Changes*, and the Library's folders are items of another kind. Nobody has read the three side by side, so the size of `1093` is a guess until this is done.

Not to be started before 0.117.0 is out.

## Plan

**In the code today**

- True that they are three, and that the database layer (`DocumentRepository`) is one. The files are 2,472, 1,604 and 763 lines now.
- `1119` changes what is listed. Moving, ordering and binning by hand are refused in Main then, and what a publish writes is one code for all kinds already (`workspace-merge-run.ts`). Restoring, deleting from the bin and emptying it stay Main's, unless `1119`'s own list says otherwise. So list the three **after `1119`**: before it, half the table is about code that is going.

**What is done**

Since `1150` to `1152`, restoring is a change and the three trees share what refuses, restores and empties, so those rows are read after them.

1. `docs/tree-operations.md`: a table for each operation, a row for each step (asked of the person, written, event, log, *Changes*, in a workspace), a column for each of the four kinds. Read them in `operations.ts`, `media-operations.ts`, `element-operations.ts` and `adapters/elements.ts`, `content-events.ts` for the events and the log, and `NOT_RECORDED` in `tests/support/operations.ts`.
2. Mark each difference, and size `1093`.

**Seen while planning, which is not the list**

- *Likely meant:* a page's redirects and its protection as a sign-in page; a large branch of media binned in the background; media's files kept thirty days; no copying of media or folders; no order in the Library.
- *Likely accidents:* pages and media are moved and binned several at a time and tried first with a dry run, Library items one at a time without; deleting several from the bin is all or nothing for pages, and passes over what is gone for the others; a page deleted from the bin raises an event that doesn't say it was in it, though emptying the bin does; the media and page events name what an item was moved from differently; an order of media doesn't say what it was before.

None of the likely accidents needs the maintainer before the table exists. Deleting several from the bin is the one people could notice.

**Tests.** None: it adds a doc. Each row names the function it was read in.

**Risk and upgrade.** None.

**Size:** S.

## Acceptance criteria

- [ ] A table in `docs/` says, for moving, ordering, binning, restoring, deleting, deleting from the bin, emptying the bin and copying, what each of pages, media, Library items and Library folders does at each step: what it asks of the person, what it writes, the event it raises, its log entry, what is recorded under *Changes*, and what a workspace does with it.
- [ ] Each difference is marked as meant, with why and the story that decided it, or as an accident.
- [ ] Each accident that people can see is put to the maintainer or made a story of its own. Nothing in `packages/` changes in this story.
- [ ] The events that webhooks, extensions and the supported API name are listed, with those whose name and shape must stay.
- [ ] `1093` is given its size from the table, and its criteria are corrected to it.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a doc.
