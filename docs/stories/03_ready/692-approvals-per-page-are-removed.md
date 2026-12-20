# 692 — Approvals per page are removed

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** after 0.106
**Depends on:** 669, 687, 691

## Story

As the maintainer, I want the code of approvals per page gone, so that nothing can start, decide or
finish a page's own request, and there is one approval system to look after.

## Context

Asked 2026-12-20, taken from story `619`'s first criterion and brought forward from 1.0. Since story
`669` no page is sent for approval on its own: the per-page send answers `410` and the bottom bar's
*Send for approval* and *Request unpublish* are gone. What is left is the path that finishes a
request already open when a site upgraded ("requests from before", `docs/workflows.md`): deciding it
in the Inbox, `crombolo approvals approve|send-back|withdraw <page>`, a page's Workflow tab and its
request graph, the remote protocol's page routes, `onEdit`, `perPageRequests` in `crombolo upgrade
check`, and the engine and tables behind them.

## Decided 2026-12-20

- **An upgrade is refused while a page's request is still open** (`619`'s rule): `crombolo upgrade
  check` and the migration name each open request, page and stage, and say to approve, send back or
  withdraw it on the release before. A site with none upgrades as usual.
- **Then everything of the per-page path goes:** its routes are removed, not stubbed (`404`, as for
  any route that never was); the `approvals` commands no longer take a page; the Inbox, the Workflow
  tab and `approvals list --history` show workspaces only; `onEdit` is no longer read or written
  (a file still carrying it is accepted and the key ignored, as an unknown key is); the per-page
  request tables are dropped by a migration of this release, after the check above.
- **Kept:** the history of requests already decided is shown where it is now read, if a screen
  reads it (the audit log keeps its entries whatever); the first step of the build says which, and
  what is dropped with the tables.

## Plan

1. **The list first:** every route, command, flag, screen, setting, port, table and test that serves
   a page's own request, by grep of the request repository, `perPageRequests`, `onEdit`, the
   `approvals` routes taking a page and the 410 stub; recorded in this story before anything goes.
2. The upgrade refusal and its migration.
3. Removal, by the list; `tests/dialect-skips.test.ts`, `covered-in-main.test.ts` and the API
   surface snapshot kept true; the fork untouched unless a seam only serves this path.

## Acceptance criteria

- [ ] The list in this story, agreed by what was removed.
- [ ] An upgrade with a page's request open is refused, naming it; without one it upgrades; tests
      on both databases, with the migration undone in every test rewind.
- [ ] Every per-page route answers `404`; no command, screen or tool offers a page's request; a test
      walks the routes (as `covered-in-main.test.ts` does for document writes) so one cannot come
      back unnoticed.
- [ ] `docs/workflows.md` loses "Requests from before" and every mention of a page's request;
      `docs/remote-protocol.md`, `docs/operations.md`, `cli:spec`, `build:template`, `api:snapshot`;
      release notes, with the upgrade note: finish every page's request before upgrading.
- [ ] Story `619`'s first criterion points here.
