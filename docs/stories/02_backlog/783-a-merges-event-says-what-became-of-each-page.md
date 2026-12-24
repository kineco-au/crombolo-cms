# 783 — A merge's event says what became of each page

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** after 0.110.0
**Depends on:** none

## Story

As a developer whose site or webhook listens for a workspace's merge, I want the event to say what
became of each page, so that what I tell people is true.

## Context

Asked for by people who host Crombolo, 2026-12-24.

`Crombolo.WorkspaceMerged` (story `400`) carries the workspace and `Change: { Key, Name, Choices? }`,
and names no page. A listener that announces "these pages are live" has to read the change and work it
out, and may announce a page the merge took down. Story `778` makes that more common: from *Publish to
Main*, unpublishing and scheduling are each a merge now.

Two events come close, and neither answers it:

- **The page's own events,** `Crombolo.ContentPublish` among them, are raised by every publish, a
  merge's included ([`webhooks.md`](../../webhooks.md)). They do not say which merge they belong to.
- **`Crombolo.ChangePublished`** carries `Change.Kind`, and is about one page's change, not a
  workspace's.

The merge knows all of it as it writes: `workspace-merge-run.ts` holds the pages it publishes and
schedules when it calls `announceMerged`.

## Decisions

Open, to be taken when it is planned:

1. **The shape** (suggested): `Pages: [{ Key, Name, Did, Cultures?, PublishAt?, UnpublishAt? }]` beside
   `Change`, `Did` one of `published`, `unpublished`, `scheduled` and `changed`, the times in UTC. The
   alternative is a list for each outcome, which a page published in one language and taken down in
   another fits better.
2. **A page with two outcomes,** such as one language published and another scheduled. Suggested: an
   entry for each.
3. **Moves, new orders and deletes.** Not asked for. Suggested: `moved` and `deleted` too, so that a
   listener never reads a deleted page as `changed`.
4. **Media, Library items, types and code.** Suggested: left out. The change names them.
5. **How many.** Suggested: up to 1,000, with `PagesMore` when there are more, as a Library event's
   `UsedBy`.

## Acceptance criteria

- [ ] `Crombolo.WorkspaceMerged` says of each page the merge wrote whether it was published,
      unpublished, scheduled, or changed without being published, with its languages where it varies,
      and the times set, in UTC.
- [ ] The same for a merge made by the last approval, one at a later time included, for *Publish to
      Main* and each item of its menu, and for a merge from the command line or another site.
- [ ] Where several workspaces are merged as one, each one's event names its own pages.
- [ ] What it says is what Main holds after the merge: a page published in the workspace that the merge
      left unpublished is not called published.
- [ ] Nothing the event carried before changes. A webhook, the site's `events` and an extension's
      handler written for 0.110.0 go on working, and a test holds the old fields.
- [ ] A merge that is refused, or tried with nothing written, raises nothing, as today.
- [ ] No new command: this adds to an event and is no operation of its own.
- [ ] `docs/webhooks.md` and the release notes.
- [ ] Tests on SQLite and Postgres.

## Implementation

_Not started._
