# 1199 — The back office’s own handlers are a file for each family

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1197

## Story

As a maintainer, I want the 85 `api…` handlers inside `createServer` moved out by family, so that a handler is found by what it is for.

## Context

Item 12 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), its third part. It is built after `1198`, in the same run of four; `1197`'s "When it is built" and "How each move is made" hold here too. It needs only `1197` to be done, but two builders in `server.ts` at once is what that order is there to avoid.

**A refactoring: nothing changes for people.** Measured and read on 2026-12-31, at `552a0b692`; nothing was run. `1091` (0.118.0) goes through every route before this and gives each one what it asks.

86 handlers (`const api…: PluginApiHandler`) stand between 6595 and 9067 of `server.ts`, and the route tables and their classifiers from 9068 to 9363: 2,799 lines with `auditPluginWrite`. All but `apiExtensions` (297 lines, 283 of its own) and `apiTypes` (181) are short, and most hand on to a file that exists.

| File in `packages/server/src/back-office/` | Handlers | Lines |
|---|---|---|
| `extensions.ts` | `apiExtensions`, `apiBundle`, `apiSite`, and `extensionRoutes` | 363 |
| `types.ts` | `apiTypes`, `apiSchemaImport`, `apiTailwindClasses`, `apiEditorTypes` | 260 |
| `code.ts` | actions and their folders, routes, middleware | 312 |
| `forms.ts` | `apiForms`, `apiSiteForms`, `apiFormEntries`, `apiLiveFormEntries` | 172 |
| `live-site.ts` | `apiLiveSite`, `apiLive`, `apiLiveReceived`, `apiData`, `apiHostToken` | 131 |
| `people.ts` | members' manager and source, group rules, sign-ins, users, service accounts, tokens, pictures, handles, *View as* | 240 |
| `site-settings.ts` | e-mail, search, analytics, synonyms, languages, maintenance, environment values, webhooks' workflows, trust, address options | 246 |
| `pages-shown.ts` | search and sharing fields, page sharing, a File, the preview's own, media access, git, reports of the browser | 152 |
| `changes.ts` | changes, notices, workspaces, releases, publishing | 108 |
| `history.ts` | history, media history, the recycle bin, `inWorkspaceNamed` | 110 |
| `inbox.ts` | inbox and what marks it read, comments, translation, approvals | 131 |
| `transfers.ts` | `apiSchemaTransfer`, `apiTransfers`, `apiChangeReport` | 136 |
| `jobs.ts` | audit, media jobs, jobs, content queries, overview | 106 |
| `words-and-shop.ts` | dictionary, commerce | 27 |
| `routes.ts` | the table, `kinded`, `typesWrite`, `importWrite`, `formsWrite`, `doingOf` | 275 |

**What the families share.** `authenticate` in all of them, and `db`, `config` and `paths` in most. `clientAddress`, `actorOf`, `pluginGate`, `workspaceScope`, `gateFiles` and `inWorkspaceNamed` in several. These are one object, `BackOfficeHandling`, made once in `createServer`; each file takes it and what is its own.

**Read as start-up runs.** The tables read every handler by name as they are made, so each family is made above them. The object `createServer` returns reads `historyRoutes`, `mediaHistoryRoutes`, `binRoutes`, `commentRoutes`, `translationRoutes` and `livePublished`, which `history.ts`, `inbox.ts` and `live-site.ts` therefore give as well.

**What isn't audited** is a list of paths (`selfAudited`, `bundleInstallPaths` and those named in `auditPluginWrite`), kept apart from the table. Putting it on the route would be better, but changes what a route is, just after `1091` did. It isn't done here; the list is lifted and tried as it is.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read the range again once `1091` is in,** and put the table above right. Firm: the families, the shared object, the order. Waiting: the counts, and what a route is given.
2. **Tests first, on the code as it is.** `tests/back-office-routes.test.ts`: `listRoutes(server.pluginApiRoutes)` in order, with method, path and class, against a list kept in the file; and for each write, whether it leaves an audit entry. Order matters, as the first match wins.
3. **`BackOfficeHandling`** and `extensions.ts`, the largest and the pattern for the others. A move.
4. **A family for each commit:** `types`, `code`, `forms`, `live-site`, `people`, `history` (before the two that use `inWorkspaceNamed`), `site-settings`, `pages-shown`, `changes`, `inbox`, `transfers`, `jobs`, `words-and-shop`. `apiTailwindClasses` is given `tailwind: () => tailwind`, never the value, which is replaced later. `pluginApiPrefix` is written below the handlers that use it; it moves up beside `paths`.
5. **`routes.ts`,** last, as `backOfficeRoutes(handlers)`. It is over 150 lines, as a table of routes is: `1186`'s list has it with that reason. `auditPluginWrite` goes to `audited.ts`.
6. **Lifted from what moved, a commit each, with a table and no site:** `isAudited(method, path, lists)`; `typesWrite`, `doingOf` and what `formsWrite` calls arranging; `formsReadOnlyBecause`; and `extensionAction(action, method)`, which says what an address under `extensions/` asks for, so that `apiExtensions` becomes a line for each and none is over 150.
7. **The guard tests.** `tests/server-bundles.test.ts` counts `bundles.handle(` once in `server.ts`, with `forSite(request)` in it: it reads `back-office/extensions.ts` for that, and checks `server.ts` has none. `vouch-boundary` reads the folder already, from `1197`. `1186`'s list: `apiExtensions` changes its file in step 3 and leaves the list in step 6.
8. **A test over the source** fails where a `PluginApiHandler` is written in `server.ts`.
9. `docs/development.md`, "Route tables", says where a new handler goes.

**What may break.** A handler that held a value which changes later: step 4 says which and how. A handler left out of the table answers 404 with no error, which step 2 finds. `inWorkspaceNamed`, which `1184` replaces afterwards, is moved as it is.

**Size:** L, in many small commits.

## Acceptance criteria

- [ ] No handler is written inside `createServer`: a test over the source fails where one is.
- [ ] The route table is the same, route for route and in order: step 2's list, written before anything moved, passes unchanged.
- [ ] What is audited is the same for every route, by the same test.
- [ ] `locked-writes`, `ids-ask-what-opening-asks` and `writers-to-main` pass unchanged: they read the routes of a running site.
- [ ] `isAudited`, `typesWrite`, `formsReadOnlyBecause` and `extensionAction` are tried by tables with no site.
- [ ] A class of Tailwind's added while the site runs is offered in the back office, as before.
- [ ] The tests there were before pass on SQLite and Postgres. None is changed but `server-bundles`, and that only in which file it reads.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases. No operation is added, so nothing joins them.
- [ ] `bun run generate` changes nothing. No command, setting or migration is added.
- [ ] `createServer` is shorter by about 2,600 lines, with the figures here, and `1186`'s list is brought up to date. That it is under 5,000 in all is `1200`'s to show, as the last of the four.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now.
