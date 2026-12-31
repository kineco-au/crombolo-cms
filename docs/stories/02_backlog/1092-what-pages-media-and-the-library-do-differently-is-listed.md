# 1092 — What pages, media and the Library do differently is listed

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1119

## Story

As a developer, I want every difference between moving, ordering, binning and deleting a page, a media item and a Library item written down, so that it is known which are meant before they are made one.

## Context

Part 2 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md), accepted by the maintainer 2026-12-30. Moving, ordering, binning, restoring, deleting, copying and emptying the recycle bin are written three times: `packages/content/src/operations.ts` (2,473 lines), `media-operations.ts` (1,780) and `element-operations.ts` (884). The database layer below them is shared already (`DocumentRepository`, told its kind by `ofKind`).

A fix lands in one and not the others. `1067` put what an item was moved from into all three events and all three log functions. `944`, `947`, `1014`, `1015` and `1017` are each something that reached pages and not media or the Library.

Read side by side on the 0.118.0 branch, nothing run. What follows starts the table.

**Which operations there are**

| | Pages | Media | Library items | Library folders |
| --- | --- | --- | --- | --- |
| Move | `move`, `moveMany` | `move`, `moveMany` | `move` | `moveFolder` |
| Order | `sort`, `sortChildrenBy` | the same | none | none |
| Bin | `trash`, `trashMany` | the same | `trash` | `trashFolder` |
| Restore | `restore` | `restore` | `restore` | `restoreFolder` |
| Delete one | `delete` | `delete` | `delete`, and `remove` from the bin | `remove`, from the bin |
| Delete several from the bin | `deleteFromBin` | `deleteFromBin` | `deleteFromBin`, folders with them | with the items |
| Empty the bin | `emptyBin` | `emptyBin`, `deleteFilesKept` | `emptyBin` | with the items |
| Copy | `copy` | none | `copy` | none |

Each file also has its own `commit`, its own words for what is in the bin (`inBinWords`, `binRefusal`), its own way of turning an error into a refusal (`refusalFrom`, `refusalOf`) and its own dry run. Pages and media each have `deniedOf`, `typeOf`, `placement` and `userIdOf`, and check a sort before a dry run with the same lines.

**Where the records are written.** This doc didn't say. The events of pages and the Library are in `packages/content/src/events.ts`, those of media in `media-operations.ts`. What is told of them is in `packages/server/src/content-events.ts` (`createContentEventSink`, `createMediaEventSink`, `createElementEventSink`, `workspaceElementEventSink`) and in `workspaceAuditSink` (`operations.ts`).

**Differences that seem meant**

- A page's redirects, its protection as a sign-in page (`assertAccess`, `heldByAccess`), its addresses and whether it is live.
- A media branch of more than 5,000 items is binned, and the bin emptied, in the background (`queueWhenLarge`), a chunk at a time. Its files are kept for some days after.
- Media made in a workspace is deleted there and not binned.
- Library folders are the site's, and are changed in Main. One that holds items isn't binned from a workspace.
- No copying of media or folders.
- What is in the bin belongs to Main. For pages the operations refuse it in a workspace. For media and the Library the routes do (`packages/api-management/src/document-writes.ts`).

**Differences that seem accidents**

| | Pages | Media | Library |
| --- | --- | --- | --- |
| Several moved or binned | All or none, with a dry run | All or none, with a dry run | One at a time (`content-commands/library-items.ts`). One refused leaves those before it done. The dry run has checks of its own |
| Several deleted from the bin | All or none | One after another, each committed. A refusal says which went | All in one. What is gone already is passed over |
| Webhooks for that | `ContentDelete` for each | **None.** The event says it came from emptying the bin, and no emptying follows. The bin's own expiry raises `MediaDelete` for each | One `ElementEmptiedRecycleBin` with the keys |
| The log when the bin is emptied | An entry for each, and one for the emptying | The same | One for the emptying, naming nothing |
| What it was moved from | `from`, with the parent, the order and the bin | `parentKey` and `fromBin` | `parentKey` and `fromBin` |
| The order before a sort | In the event | Not in it | No sort |
| A copy | Asked where it may go, with a dry run | None | Asks neither |
| A rollback in the log | `Rollback` on a `DocumentVersion` | `Rollback` on `Media` | `RollBack` |
| Deleted in a workspace, in the log | Named | Named | The name is lost where the item was made there: `workspaceElementEventSink` doesn't take it from the event |

**What must keep its name and shape,** as webhooks, a site's `events` and extensions hear them (`docs/webhooks.md`, `packages/data/src/schema/webhook-event-names.ts`): every `Crombolo.Content…`, `Crombolo.Media…` and `Crombolo.Element…` event. They are not regular: media's save is `MediaSave`, and a media rollback raises it. A Library folder raises none.

## What it waits for

`1119`. After it, moving, ordering, binning and copying by hand are refused in Main, so half of each table is reached only in a workspace, and a publish writes for all kinds in one place (`workspace-merge-run.ts`). The lists above are firm. The columns *in Main* and *Changes* wait.

## To decide

Nothing here. The accidents that people can see are put to the maintainer in `1093`, where they are mended.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read again,** once `1119` is in: the three files, `packages/server/src/adapters/elements.ts`, `content-events.ts`, `content-commands/recycle-bin.ts` and `library-items.ts`. Correct the lists above.
2. **The test first:** `tests/tree-operations-doc.test.ts`. It reads the tables of the doc and fails where
   - a method of `DocumentOperations`, `MediaOperations` or `ElementOperations` is in no row and not in the test's list of those that aren't of the tree (a save, a publish, a rollback), each with why. The names are read from an object each `create…Operations` makes, so a new one is met by the test;
   - a cell for an event, its webhook or its log action differs from what `webhookFor`, `mediaWebhookFor`, `elementWebhookFor`, `auditFor`, `mediaAuditFor` and `elementAuditFor` answer. They are pure, and the test calls them;
   - the *Changes* cell differs from `NOT_RECORDED` in `tests/support/operations.ts`;
   - a difference isn't marked, or a mark names a story that isn't there.
3. **`docs/tree-operations.md`:** a table for each of the eight operations, a column for each of the four kinds, a row for each step: asked of the person, refused, written, event, webhook, log, *Changes*, in a workspace, a dry run. Each cell names its function. `docs/architecture.md`, *Content writes*, points at it.
4. **Mark each difference** meant, with why and its story, or an accident.
5. **Correct `1093`** and give it its size.

**What the test can't hold.** What is asked of the person and what is refused is in the code's flow, not in a value. Those rows name the test that holds each, and the test checks that it exists. `1093` makes them one list.

**Risk and upgrade.** None: a doc and a test.

**Size:** S.

## Acceptance criteria

- [ ] `docs/tree-operations.md` says, for moving, ordering, binning, restoring, deleting, deleting from the bin, emptying the bin and copying, what each of pages, media, Library items and Library folders does at each step.
- [ ] `tests/tree-operations-doc.test.ts` failed first, and fails for an operation with no row and for an event, webhook, log action or *Changes* cell that differs from the code. It uses no database, so it runs once.
- [ ] Each difference is marked as meant, with why and the story that decided it, or as an accident.
- [ ] Each accident that people can see is in `1093`'s decisions or is a story of its own. Nothing in `packages/` changes in this story, so the release notes don't name it.
- [ ] The events that webhooks, extensions and the supported API name are listed, with those whose name and shape must stay.
- [ ] `1093` is given its size from the table, and its criteria are corrected to it.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a doc and its test.
