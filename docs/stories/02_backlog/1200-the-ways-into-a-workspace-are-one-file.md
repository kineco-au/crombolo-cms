# 1200 — The ways into a workspace are one file

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1197, 1184

## Story

As a maintainer, I want what decides whether a request is for Main, a workspace or a preview in one file, so that the order of its gates, a security rule, is read in one place.

## Context

Item 12 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), its last part, and the last of the four that take `server.ts` apart. `1197`'s "When it is built" and "How each move is made" hold here too.

**A refactoring: nothing changes for people.** Measured and read on 2026-12-31, at `552a0b692`; nothing was run.

Lines 4927–5804 of `server.ts`, 878. The 79 of them about which files a workspace shows go with media in `1197`, which leaves 799 that read 16 values and nine functions, and give 22:

| What | Lines, about | Functions |
|---|---|---|
| Who a person is at the host's provider | 20 | `hostIdentityOf`: not a way in, goes to `back-office/live-site.ts` with the host token |
| A workspace's own site: its address, links and hand-off | 130 | `workspaceOrigin`, `workspaceOpenUrl`, `workspaceLinks`, `stillAllowed`, `accessFromLink`, `accessFromHandoff` |
| Main's way in, on a closed site | 190 | `sharedOpenUrl`, `mayLookAtShared`, `sharedRoutes`, `sharedRights`, `swapForSharedCookie`, `sharedRefusal`, `carriesSharedWayIn` |
| Which a request is for, and answering it there | 175 | `inWorkspaceSite`, `asksForLink`, `anyPreflight`, `posterOf`, `inWorkspaceOf` |
| Previews and preview links | 280 | `askForPreviewLink`, `usePreviewLink`, `linkedPreview`, `mainPreviewLink`, `previewsMain`, `mayPreviewIn`, `previewPlaceOf`, `previewInWorkspace`, `editorOf`, `previewLinkOpens` |

**It goes before `1184`, not after.** The outline had it wait. `1184` changes who is let in, for an approver who isn't a member; this changes nothing. Moved first, `1184` is a small change in a small file, and its diff shows the one thing that must be looked at. The other way round, a change to a security rule is made in the long file and then moved, and has to be read twice. What `1184` replaces, `mayPreviewIn` here and `inWorkspaceNamed` in `back-office/history.ts`, is moved as it is.

It does wait for `1091` and `1034`, both 0.118.0: every route, tried as every kind of person, is what this stands on.

**The gates, in order, as read.** `inWorkspaceSite` runs first, round everything; `route` after it.

| | Asked by `inWorkspaceSite` | Then |
|---|---|---|
| 1 | A checkout or an order with a pass or its cookie | answered there, on any host |
| 2 | An address workspaces' sites leave alone (`besideWorkspaceSites`) | goes on |
| 3 | A browser's preflight to the Delivery API | goes on |
| 4 | Not a workspace's host, the Delivery API, no link's header, a preview token | the workspace's drafts |
| 5 | Not a workspace's host, a preview in a workspace | the workspace's drafts |
| 6 | Workspaces have hosts, and this isn't one | goes on |
| 7 | Not a workspace's host, a way into Main in the address | goes on, to gate 14 |
| 8 | No host, hand-off, link, header or cookie | goes on, but for a preflight that names a link, which is told the same whatever is there |
| 9 | A hand-off or a link in a `GET` or `HEAD` address | swapped for the cookie, sent on; 400 where the address would leave the site |
| 10 | Access that no longer holds, or is another workspace's | on a workspace's host, 404; else goes on, as Main |
| 11 | Access that holds | the workspace's site |

| | Asked by `route` | Then |
|---|---|---|
| 12 | Leaving a preview | answered, on a closed site too |
| 13 | The Delivery API on a closed site: its key, a user, Main's cookie | refused, or answered |
| 14 | The back office's own, and then a way into Main in the address | the cookie, sent on |
| 15 | A closed site: the shop's notice, `robots.txt`, a user, a preview link, Main's cookie | in that order, else refused |

**The swaps aren't the same.** Main's uses up its hand-off, notes the link's use in the audit log, and may clear a workspace's cookie; a workspace's does none of these there (its hand-off is used up in `accessFromHandoff`) and checks the host. What they share is the address cleaned, the refusal where it would leave the site, and the headers of the redirect; a preview link does the same a third time. That is what is written once. The outline's "one swap" would have joined rules that differ.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read `inWorkspaceSite` and `route` again once `1091`, `1034` and `1221` are in,** and put the two tables right. `1221` has a workspace's own address serve its public files, probably in `inWorkspaceOf`. Firm: the split and its order. Waiting: the rows.
2. **Tests first, on the code as it is.** `tests/ways-in.test.ts`: a case for each row, and for each pair of neighbours that one request could both meet, that request, so that swapping the two fails. `preview-link`, `workspace-sites`, `workspace-preview`, `shared-workspace` and `order-pass` have some of these; each row names its test, and only what is missing is added. The builder swaps each such pair by hand once and sees it fail.
3. **`packages/server/src/previews-asked.ts`,** a move: previews and preview links. It keeps `linkedPreviews` and `previewPlaces`, the two `WeakMap`s that remember an answer for each request: nothing outside reads them. `mayPreviewIn` is read as `developerTools` is made (10345), so this file is made above that.
4. **`packages/server/src/ways-in.ts`,** a move: Main's way in, a workspace's, and `inWorkspaceSite`. Given the previews, and the chain's `inOrderVisit` as an arrow, since the chain is given these in turn. `sharedRenderer`, Main's, is what `sharedRoutes.render` has today, and it stays Main's.
5. **Lifted, a commit each, with a table and no site:** `sentOnWithout(url, names)`, the cleaned address with its headers or the refusal, for the three swaps; `asksForLink` and `carriesSharedWayIn`, pure already. The gates of `inWorkspaceSite` stay as they are written, in one function, in order: what each reads from the database is read as it is reached, and a stranger's request mustn't cost a query it doesn't today.
6. **The guard tests.** `tests/open-workspaces-read.test.ts` counts two readers of workspaces in `server.ts`. The one in `accessFromLink` moves: `server.ts` has 1 and `ways-in.ts` 1, each with its reason. `1186`'s list needs nothing: none of these is over 150 lines.
7. **Docs that name `server.ts` for this:** `docs/workspaces.md` (`findPreviewPlace`, `inWorkspaceOf`, `posterOf`), `docs/development.md`, and `docs/architecture.md`, whose table of the order points at `ways-in.ts` for gates 1 to 11.

**What may break.** The order of the gates is a security rule, and this is the one part of `server.ts` where a mistake lets someone in. That is why the tests of step 2 come first and are seen to fail, why each move is a commit with nothing else in it, and why it goes last of the four.

**Size:** L for the care it needs; the code that moves is small.

## Acceptance criteria

- [ ] The tables of gates are here as they were found, and `tests/ways-in.test.ts` has a case for each row. A test fails where two neighbours that one request could meet are swapped, tried once by hand and noted here.
- [ ] Those tests are written and pass before anything moves, and pass unchanged after.
- [ ] The cleaned address and its redirect are made by one function for Main, a workspace and a preview link. What each checks and records stays its own.
- [ ] Nobody reaches a workspace, a preview or a file of one that they couldn't before: `1034`'s tests pass unchanged.
- [ ] A request from a stranger sends no more statements than it did, for a site with and without workspaces' hosts.
- [ ] `preview-link`, `preview-link-intercepts`, `workspace-sites`, `workspace-preview`, `shared-workspace`, `shared-page-preview`, `media-seen-by-link`, `delivery-preview` and `order-pass` pass unchanged.
- [ ] The tests there were before pass on SQLite and Postgres. None is changed but the list in `open-workspaces-read`.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases. No operation is added, so nothing joins them.
- [ ] `bun run generate` changes nothing. No command, setting or migration is added.
- [ ] `createServer` is under 5,000 lines in all, after the four, with the figures here.
- [ ] Nothing is in the release notes, as nothing changes for people. The docs of step 7 say where the code is now.
