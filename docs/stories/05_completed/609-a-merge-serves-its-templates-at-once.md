# 609 — A merge serves its templates at once

**Epic:** I — Hardening · **Priority:** must · **Size:** S
**Depends on:** 377, 528

## Story

As someone merging a change that brings templates, I want its pages served with them from the
first visit, so that no visitor is told a published page does not exist.

## Context

Found on 0.101.1. After a merge that brings a page type and its template, the first requests for
its pages answer 404, however long after the merge they come. They are right about a second later,
with no restart. Measured on one server:

| First asked for | Answer |
|---|---|
| 25 s after the merge | 404, then 200 a second later |
| 8 s after, 20 requests at once | 404 for all, then 200 for all a second later |

`/health` says `behind: false` meanwhile, as the content is up to date and the templates are not.

A server renders from a copy of `components/` (`ViewSnapshots`). A save in the back office takes a
new copy before it answers. A merge only leaves a notice for every server, its own included, and
hearing it does no more than mark the copy to be looked at again. The look starts with the next
request, which is answered from the old copy: a page with no template there, or a template as it
was before the merge.

## Plan

1. The server that merges takes its new copy before the merge answers, as a save does, and tells
   the others its hash. An undo goes the same way.
2. A server told of new templates looks at once, not at its next request, and again until it has
   them or the 20 seconds it looks eagerly for are over.
3. A page with no template in the copy waits for a look already under way before it answers 404.

**No new command:** nothing here is asked for by hand.

## Acceptance criteria

- [x] The first request after a merge, or an undo, renders with the templates it brought.
- [x] Another server on the same database renders with them once it has heard of the merge, with no
      request needed first.
- [x] A template that reaches a server's disk after the notice is taken without a request.
- [x] A page whose type has no template still answers 404.
- [x] Tests run on SQLite and Postgres.

## As built

- `apply`'s `after` (`workspace-schema.ts`) takes the server's new copy through `takeViews` and
  puts its hash in the notice. A merge and an undo both go through it. The server that merged still
  hears its own notice, for the stylesheets and other files it keeps.
- `ViewSnapshots.look()` starts the look and repeats it until the hash announced is reached or the
  window closes. The server calls it as it hears a notice, or finds it missed some.
- The renderer asks again for a template it did not find, once a look under way is done.
- A server other than the one that merged hears of it at its next poll, up to 5 seconds later on
  SQLite. Its content and its templates arrive together then. A changed template may be served as
  it was for the moment that look takes; a missing one is waited for.
- Tests are in `tests/change-transfer.test.ts`, `tests/views-reload.test.ts` and
  `tests/view-snapshots.test.ts`.
