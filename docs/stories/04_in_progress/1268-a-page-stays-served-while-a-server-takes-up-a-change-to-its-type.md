# 1268 — A page stays served on a running server while it takes up a change to its type

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1339

## Story

As a visitor, I want a page to be there while the site changes its type, so that an editor's work on the types is never an outage.

## Context

Seen while `1097` was built: after a change to a type, a sync and a new server starting, the server that was already running answered 404 for a live page, for less than a second. No server had been stopped.

## What the tests showed

`tests/page-stays-served.test.ts` asks two servers for a page, and for its Delivery API answer, without a pause. Meanwhile its type is changed and taken up, or a third server starts, or both. It tries a server with a folder of its own and one that shares the folder.

| Release | The type is changed | Another server starts | Both |
| --- | --- | --- | --- |
| v0.117.1 | as before | 404 | 404, for longer |
| just before `1339` (49695c601) | as before | 404 | 404 |
| with `1339`, land-118 at 7d2a439a1 | as before | as before | as before |

Tried on SQLite and Postgres. With `1339` all six pass on both. Before it, the four where another server starts fail on both, except that on v0.117.1 on Postgres the one with a shared folder and no change to the type missed nothing in its one run. The 404 lasts for moments only, so a run can miss it.

**So the change to the type was never the cause.** The server that started emptied the folder that the running ones draw their pages from. `1339` mends that, and there is nothing else to change.

**What the visitor got:** *Not Found* in plain text with status 404, and no `cache-control` header. The server doesn't keep such an answer. A CDN that keeps 404s by a rule of its own may have. The Delivery API answered as before throughout, as it needs no template.

## Acceptance criteria

- [x] A page and its Delivery API answer are served on every server while a change to its type is published and taken up, with a folder of its own and with a shared one.
- [x] The same while another server starts, before and after the type was changed.
- [x] The test fails on v0.117.1 and on the commit before `1339`, on SQLite and Postgres, so it is shown what mended it.
- [x] No migration, command or setting. `1339`'s release note covers it.
